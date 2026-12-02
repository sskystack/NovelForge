from uuid import UUID

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel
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
from novelforge.projects.memory import BookMemory, MemoryEntry, Position, digest
from novelforge.projects.models import Novel
from novelforge.projects.service import get_novel

router = APIRouter(prefix="/novels/{novel_id}", tags=["manuscript-memory"])


@router.get("/memory/files")
def files(
    novel_id: UUID,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    memory = BookMemory(db, get_novel(db, user, novel_id))
    if root := getattr(request.app.state, "memory_root", None):
        from novelforge.projects.memory_files import publish

        try:
            publish(request.app.state.session_factory, root, novel_id)
        except OSError as exc:
            raise Problem(
                503,
                "MEMORY_COPY_PENDING",
                "文件待同步",
                "作品已保存在数据库。请检查磁盘空间后重新打开记忆文件。",
            ) from exc
    return memory.documents()


@router.post("/chapters/{chapter_id}/memory/at")
def at(
    novel_id: UUID,
    chapter_id: UUID,
    payload: Position,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    _csrf: None = Depends(require_csrf),
):
    memory = BookMemory(db, get_novel(db, user, novel_id))
    return memory.packet(get_chapter(db, user, novel_id, chapter_id), payload)


class Anchor(BaseModel):
    position: Position
    text: str


class Capture(Anchor, MemoryEntry):
    pass


def check_anchor(memory, chapter, anchor):
    lines = memory.lines(chapter)
    i = anchor.position.before
    if (
        i >= len(lines)
        or digest(lines[:i]) != anchor.position.digest
        or lines[i] != anchor.text.strip()
    ):
        raise Problem(
            409, "MEMORY_SOURCE_CHANGED", "来源尚未保存", "请保存当前正文，再从需要记录的段落确认。"
        )
    return lines


@router.post("/chapters/{chapter_id}/memory/suggest")
def suggest(
    novel_id: UUID,
    chapter_id: UUID,
    payload: Anchor,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    _csrf: None = Depends(require_csrf),
):
    memory = BookMemory(db, get_novel(db, user, novel_id))
    chapter = get_chapter(db, user, novel_id, chapter_id)
    check_anchor(memory, chapter, payload)
    settings = effective_settings(db, user.id, request.app.state.settings)
    if settings.ai_provider == "mock":
        return {"suggestion": payload.text[:600], "mode": "extract"}
    try:
        result = create_chat_provider(settings).chat(
            [
                ChatMessage(
                    "system",
                    "摘出本段明确发生的一个状态变化或获得的信息，用一句话区分谁知道什么。"
                    "只根据原文。若证据不足，回答“没有明确变化”。不要推测。",
                ),
                ChatMessage("user", payload.text[:4000]),
            ],
            model=settings.ai_chat_model,
            max_output_tokens=300,
        )
        if not result.content.strip():
            raise ProviderError("empty suggestion")
        return {"suggestion": result.content.strip()[:600], "mode": "ai"}
    except ProviderError as exc:
        raise Problem(502, "MEMORY_SUGGEST_FAILED", "提取失败", "可以重试或自己记录变化。") from exc


@router.post("/chapters/{chapter_id}/memory/entries")
def capture(
    novel_id: UUID,
    chapter_id: UUID,
    payload: Capture,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    _csrf: None = Depends(require_csrf),
):
    novel = get_novel(db, user, novel_id)
    memory = BookMemory(db, novel)
    chapter = get_chapter(db, user, novel_id, chapter_id)
    lines = check_anchor(memory, chapter, payload)
    if (
        chapter.current_version != payload.version
        or payload.paragraph != payload.position.before + 1
    ):
        raise Problem(409, "MEMORY_SOURCE_CHANGED", "来源已更新", "请重新载入当前章节。")
    entry = {
        **payload.model_dump(exclude={"text", "position"}),
        "chapter_id": str(chapter_id),
        "proof": digest(lines[: payload.paragraph]),
        "upstream": memory.upstream[chapter.id],
    }
    entries = memory.store["entries"]
    if entry not in entries:
        store = {**memory.store, "entries": [*entries, entry]}
        changed = db.execute(
            update(Novel)
            .where(Novel.id == novel.id, Novel.settings == novel.settings)
            .values(settings={**novel.settings, "memory": store})
            .execution_options(synchronize_session=False)
        )
        if changed.rowcount != 1:
            db.rollback()
            raise Problem(409, "MEMORY_CHANGED", "记忆已更新", "请重试以合并最新的笔记。")
        db.info.setdefault("memory_updates", set()).add(novel_id)
        db.commit()
    return {"saved": True}
