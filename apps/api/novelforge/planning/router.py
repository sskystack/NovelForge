import json
from uuid import UUID

from fastapi import APIRouter, Depends, Header, Query, Request, Response, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from novelforge.ai.factory import create_chat_provider
from novelforge.ai.local_config import effective_settings
from novelforge.ai.providers import ChatMessage, ProviderError
from novelforge.database import get_db
from novelforge.errors import Problem
from novelforge.identity.dependencies import get_current_user, require_csrf
from novelforge.identity.models import User
from novelforge.planning.models import Chapter, OutlineNode
from novelforge.planning.schemas import (
    ChapterCreate,
    ChapterPage,
    ChapterRead,
    ChapterUpdate,
    ChapterVersionRead,
    OutlineNodeCreate,
    OutlineNodeRead,
    OutlineNodeUpdate,
    OutlineReorder,
)
from novelforge.planning.service import (
    create_chapter,
    create_outline_node,
    delete_chapter,
    delete_outline_node,
    get_chapter,
    get_outline_node,
    list_chapter_versions,
    list_chapters,
    list_outline_tree,
    reorder_outline_nodes,
    restore_chapter_version,
    update_chapter,
    update_outline_node,
)
from novelforge.projects.memory import BookMemory, Position, digest
from novelforge.projects.service import get_novel

router = APIRouter(prefix="/novels/{novel_id}", tags=["planning"])


@router.get("/outlines", response_model=list[OutlineNodeRead])
def get_outlines(
    novel_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[OutlineNodeRead]:
    return list_outline_tree(db, user, novel_id)


@router.post("/outlines", response_model=OutlineNodeRead, status_code=status.HTTP_201_CREATED)
def post_outline(
    novel_id: UUID,
    payload: OutlineNodeCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    _csrf: None = Depends(require_csrf),
) -> OutlineNode:
    return create_outline_node(db, user, novel_id, payload)


@router.post("/outlines/reorder", response_model=list[OutlineNodeRead])
def post_outline_reorder(
    novel_id: UUID,
    payload: OutlineReorder,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    _csrf: None = Depends(require_csrf),
) -> list[OutlineNode]:
    return reorder_outline_nodes(
        db,
        user,
        novel_id,
        payload.parent_id,
        payload.ordered_node_ids,
    )


@router.get("/outlines/{node_id}", response_model=OutlineNodeRead)
def get_outline(
    novel_id: UUID,
    node_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OutlineNode:
    get_novel(db, user, novel_id)
    return get_outline_node(db, novel_id, node_id)


@router.patch("/outlines/{node_id}", response_model=OutlineNodeRead)
def patch_outline(
    novel_id: UUID,
    node_id: UUID,
    payload: OutlineNodeUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    _csrf: None = Depends(require_csrf),
) -> OutlineNode:
    return update_outline_node(db, user, novel_id, node_id, payload)


@router.delete("/outlines/{node_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_outline(
    novel_id: UUID,
    node_id: UUID,
    response: Response,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    _csrf: None = Depends(require_csrf),
) -> Response:
    delete_outline_node(db, user, novel_id, node_id)
    response.status_code = status.HTTP_204_NO_CONTENT
    return response


@router.get("/chapters", response_model=ChapterPage)
def get_chapters(
    novel_id: UUID,
    limit: int = Query(default=20, ge=1, le=100),
    cursor: str | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ChapterPage:
    return list_chapters(db, user, novel_id, limit, cursor)


@router.post("/chapters", response_model=ChapterRead, status_code=status.HTTP_201_CREATED)
def post_chapter(
    novel_id: UUID,
    payload: ChapterCreate,
    response: Response,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    _csrf: None = Depends(require_csrf),
) -> Chapter:
    chapter = create_chapter(db, user, novel_id, payload)
    response.headers["ETag"] = f'"{chapter.current_version}"'
    return chapter


@router.get("/chapters/{chapter_id}", response_model=ChapterRead)
def get_chapter_by_id(
    novel_id: UUID,
    chapter_id: UUID,
    response: Response,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Chapter:
    chapter = get_chapter(db, user, novel_id, chapter_id)
    response.headers["ETag"] = f'"{chapter.current_version}"'
    return chapter


@router.get("/chapters/{chapter_id}/versions", response_model=list[ChapterVersionRead])
def get_chapter_versions(
    novel_id: UUID,
    chapter_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ChapterVersionRead]:
    return list_chapter_versions(db, user, novel_id, chapter_id)


@router.patch("/chapters/{chapter_id}", response_model=ChapterRead)
def patch_chapter(
    novel_id: UUID,
    chapter_id: UUID,
    payload: ChapterUpdate,
    response: Response,
    if_match: str = Header(alias="If-Match"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    _csrf: None = Depends(require_csrf),
) -> Chapter:
    chapter = get_chapter(db, user, novel_id, chapter_id)
    updated = update_chapter(db, user, chapter, payload, _parse_if_match(if_match))
    response.headers["ETag"] = f'"{updated.current_version}"'
    return updated


@router.post(
    "/chapters/{chapter_id}/restore/{version_id}",
    response_model=ChapterRead,
)
def post_restore_chapter_version(
    novel_id: UUID,
    chapter_id: UUID,
    version_id: UUID,
    response: Response,
    if_match: str = Header(alias="If-Match"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    _csrf: None = Depends(require_csrf),
) -> Chapter:
    chapter = get_chapter(db, user, novel_id, chapter_id)
    restored = restore_chapter_version(
        db,
        user,
        chapter,
        version_id,
        _parse_if_match(if_match),
    )
    response.headers["ETag"] = f'"{restored.current_version}"'
    return restored


@router.delete("/chapters/{chapter_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_chapter(
    novel_id: UUID,
    chapter_id: UUID,
    response: Response,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    _csrf: None = Depends(require_csrf),
) -> Response:
    delete_chapter(db, get_chapter(db, user, novel_id, chapter_id))
    response.status_code = status.HTTP_204_NO_CONTENT
    return response


def _parse_if_match(value: str) -> int:
    candidate = value.strip()
    if candidate.startswith("W/") or "," in candidate or candidate == "*":
        raise Problem(
            400,
            "INVALID_IF_MATCH",
            "Invalid If-Match",
            "Provide one strong chapter version ETag.",
        )
    if len(candidate) >= 2 and candidate[0] == '"' and candidate[-1] == '"':
        candidate = candidate[1:-1]
    try:
        version = int(candidate)
    except ValueError as error:
        raise Problem(
            400,
            "INVALID_IF_MATCH",
            "Invalid If-Match",
            "If-Match must contain a chapter version number.",
        ) from error
    if version < 0:
        raise Problem(
            400,
            "INVALID_IF_MATCH",
            "Invalid If-Match",
            "Chapter version cannot be negative.",
        )
    return version


class PlanSuggestion(BaseModel):
    title: str = Field(min_length=1, max_length=100)
    purpose: str = Field(min_length=1, max_length=500)
    conflict: str = Field(min_length=1, max_length=500)
    thread: str = Field(min_length=1, max_length=500)
    hook: str = Field(min_length=1, max_length=500)
    scenes: list[str] = Field(min_length=1, max_length=6)


class PlanRequest(BaseModel):
    direction: str = Field(default="", max_length=3000)


class PlanChoices(BaseModel):
    choices: list[PlanSuggestion] = Field(min_length=2, max_length=3)


@router.post("/chapters/{chapter_id}/plan-options", response_model=PlanChoices)
def plan_options(
    novel_id: UUID,
    chapter_id: UUID,
    payload: PlanRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    _csrf: None = Depends(require_csrf),
):
    novel = get_novel(db, user, novel_id)
    chapter = get_chapter(db, user, novel_id, chapter_id)
    memory = BookMemory(db, novel)
    context = memory.packet(chapter, Position(before=0, digest=digest([])))
    index = next(i for i, record in enumerate(memory.chapters) if record.id == chapter.id)
    if index:
        context["previous_summary"] = memory.chapters[index - 1].summary[:1200]
    context["direction"] = payload.direction
    settings = effective_settings(db, user.id, request.app.state.settings, stage="planning")
    if settings.ai_provider == "mock":
        raise Problem(
            422, "MODEL_REQUIRED", "需要写作模型", "可以使用本地构思卡，或先连接写作模型。"
        )
    instruction = (
        "你是长篇小说编辑。根据小说当前时点，给新手作者两三个后果明显不同的本章走向。"
        "使用上章结果、人物现状和未收线索。无可用事实时才提议新设定。"
        "每个选项标题短，各字段使用中文，明确本章作用、冲突、推进哪条线、留给后续什么。"
        "每场戏简述角色的目标、阻碍和结果。用户若给了混合或追问方向，则围绕该方向给出可执行方案。"
        "只输出JSON，格式为 {\"choices\":[{\"title\":\"\",\"purpose\":\"\","
        "\"conflict\":\"\",\"thread\":\"\",\"hook\":\"\",\"scenes\":[\"\"]}]}。"
    )
    try:
        response = create_chat_provider(settings).chat(
            [
                ChatMessage("system", instruction),
                ChatMessage("user", json.dumps(context, ensure_ascii=False)),
            ],
            model=settings.ai_chat_model,
            max_output_tokens=2100,
        )
        content = response.content.strip()
        if content.startswith("```"):
            content = content.partition("\n")[2].removesuffix("```").strip()
        return PlanChoices.model_validate_json(content)
    except (ValueError, ProviderError) as exc:
        raise Problem(
            502, "PLAN_GENERATION_FAILED", "构思未完成", "可以重试或继续用本地构思卡。"
        ) from exc
