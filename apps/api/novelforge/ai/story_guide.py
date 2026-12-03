import json
from uuid import UUID

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import update
from sqlalchemy.orm import Session

from novelforge.ai.factory import create_chat_provider
from novelforge.ai.local_config import effective_settings
from novelforge.ai.providers import ChatMessage, ProviderError
from novelforge.database import get_db
from novelforge.errors import Problem
from novelforge.identity.dependencies import get_current_user, require_csrf
from novelforge.identity.models import User
from novelforge.planning.service import get_chapter
from novelforge.projects.memory import BookMemory
from novelforge.projects.models import Novel
from novelforge.projects.service import get_novel
from novelforge.projects.story_notes import StoryGuide, StoryNote, Topic

router = APIRouter(tags=["story-guide"])


class PromptContext(BaseModel):
    novel_id: UUID | None = None
    chapter_id: UUID | None = None
    topic: Topic
    notes: list[StoryNote] = Field(default_factory=list, max_length=24)
    premise: str = Field(default="", max_length=2000)
    chapter_excerpt: str = Field(default="", max_length=3500)
    thought: str = Field(default="", max_length=3000)
    previous_question: str = Field(default="", max_length=500)


class Suggestion(BaseModel):
    question: str = Field(min_length=1, max_length=500)
    choices: list[str] = Field(min_length=2, max_length=3)


class PromptReply(BaseModel):
    mode: str
    suggestion: Suggestion | None = None


@router.post("/story-guide/prompt", response_model=PromptReply)
def ask(
    payload: PromptContext,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    _csrf: None = Depends(require_csrf),
):
    settings = effective_settings(db, user.id, request.app.state.settings, stage="planning")
    context = payload.model_dump(exclude={"novel_id", "chapter_id"})
    if payload.novel_id is not None and payload.chapter_id is not None:
        chapter = get_chapter(db, user, payload.novel_id, payload.chapter_id)
        book = BookMemory(db, get_novel(db, user, payload.novel_id))
        context["memory_at_chapter_end"] = book.packet(chapter, book.end_position(chapter))
    if settings.ai_provider == "mock":
        return PromptReply(mode="offline")
    instruction = (
        "你是陪新手理思路的小说编辑。用作者使用的语言。每回合只问一个能凭直觉回答的小问题。"
        "从作者的原话、排斥的走向、或章节末尾的具体动作出发。遇到拒绝就换角度。"
        "topic含义：seed找画面，interest找在意之处，cause找行动和后果，arc找全书牵挂，"
        "opening找第一场戏，next从已写章节看接下来的选择及其对全书的影响。"
        "给两三个具体、后果不同的可选回答，作者也能自由回答。没有想法时从感官或片段开始。"
        "保留不确定的地方。review为true的旧笔记尚待作者核对。思路笔记、片段、构思均是素材。"
        "只输出JSON对象，question是一个简短的问题，choices是二至三个短字符串，每条至多150字。"
    )
    try:
        result = create_chat_provider(settings).chat(
            [
                ChatMessage("system", instruction),
                ChatMessage("user", json.dumps(context, ensure_ascii=False)),
            ],
            model=settings.ai_chat_model,
            max_output_tokens=750,
        )
        content = result.content.strip()
        if content.startswith("```"):
            content = content.partition("\n")[2].removesuffix("```").strip()
        suggestion = Suggestion.model_validate(json.loads(content))
        if any(not value.strip() or len(value) > 300 for value in suggestion.choices):
            raise ValueError("invalid choice")
        if not suggestion.question.strip():
            raise ValueError("empty question")
        return PromptReply(mode="ai", suggestion=suggestion)
    except (ValueError, ValidationError, ProviderError) as exc:
        raise Problem(
            502, "STORY_GUIDE_FAILED", "追问暂时不可用", "可以重试，也可以用本地问题接着写。"
        ) from exc


def current(novel: Novel) -> StoryGuide:
    return StoryGuide.model_validate(novel.settings.get("story_guide", {}))


@router.get("/novels/{novel_id}/story-guide", response_model=StoryGuide)
def read(novel_id: UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return current(get_novel(db, user, novel_id))


@router.patch("/novels/{novel_id}/story-guide", response_model=StoryGuide)
def save(
    novel_id: UUID,
    payload: StoryGuide,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    _csrf: None = Depends(require_csrf),
):
    novel = get_novel(db, user, novel_id)
    conflict = Problem(
        409,
        "STORY_GUIDE_CHANGED",
        "思路笔记已更新",
        "另一个窗口已保存修改。请重新打开笔记，核对后再保存。",
    )
    if current(novel).revision != payload.revision:
        raise conflict
    saved = payload.model_copy(update={"revision": payload.revision + 1})
    changed = db.execute(
        update(Novel)
        .where(
            Novel.id == novel_id, Novel.owner_user_id == user.id, Novel.settings == novel.settings
        )
        .values(settings={**novel.settings, "story_guide": saved.model_dump()})
        .execution_options(synchronize_session=False)
    )
    if changed.rowcount != 1:
        db.rollback()
        raise conflict
    db.info.setdefault("memory_updates", set()).add(novel_id)
    db.commit()
    return saved
