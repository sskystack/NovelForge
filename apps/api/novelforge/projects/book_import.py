"""Analyze a manuscript in reading order and import a reviewed preview atomically."""

import hashlib
import json
import re
from typing import Literal
from uuid import UUID, uuid5

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from novelforge.ai.factory import create_chat_provider
from novelforge.ai.local_config import effective_settings
from novelforge.ai.providers import ChatMessage, ProviderError
from novelforge.database import get_db
from novelforge.errors import Problem
from novelforge.identity.dependencies import get_current_user, require_csrf
from novelforge.identity.models import User
from novelforge.planning.models import Chapter, ContentFormat
from novelforge.planning.service import _make_version
from novelforge.projects.memory import BookMemory, digest, new_memory, paragraphs
from novelforge.projects.models import Novel
from novelforge.projects.schemas import NovelRead

router = APIRouter(prefix="/book-import", tags=["book-import"])
heading = re.compile(
    r"^(?:#{1,3}[ \t]+[^\n]+|[ \t]*(?:第[零〇一二两三四五六七八九十百千万\d]+[章节回卷]"
    r"|Chapter\s+(?:\d+|[IVXLCDM]+)\b)[^\n]{0,120})$",
    re.M | re.I,
)


class Manuscript(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    text: str = Field(min_length=1, max_length=2_000_000)
    mode: Literal["reference", "continue"]


class Summary(BaseModel):
    title: str
    summary: str = Field(max_length=3000)


class Person(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    state: str = Field(min_length=1, max_length=600)


class Variant(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    premise: str = Field(min_length=1, max_length=3000)
    setting: str = Field(min_length=1, max_length=3000)


class Analysis(BaseModel):
    plot: str = Field(max_length=5000)
    setting: str = Field(max_length=5000)
    characters: list[Person] = Field(max_length=100)
    threads: list[str] = Field(max_length=100)
    chapters: list[Summary]
    variants: list[Variant] = Field(default_factory=list, max_length=3)


class Create(Manuscript):
    analysis: Analysis
    variant_index: int | None = Field(default=None, ge=0, le=2)
    request_id: UUID


def split_book(source):
    if not source.text.strip() or not source.title.strip():
        raise Problem(422, "EMPTY_BOOK", "书名或正文为空", "请填写书名并导入正文。")
    matches = list(heading.finditer(source.text))
    starts = [(m.start(), m.group().strip().lstrip("#").strip()[:200]) for m in matches]
    if not starts or starts[0][0] > 0:
        starts.insert(0, (0, "序言" if matches else source.title.strip()))
    return [
        (title, source.text[start:end])
        for (start, title), end in zip(
            starts, [s for s, _ in starts[1:]] + [len(source.text)], strict=True
        )
    ]


def batches(chapters):
    group, size = [], 0
    for index, (title, body) in enumerate(chapters):
        for offset in range(0, len(body), 12000):
            part = body[offset : offset + 12000]
            if group and (size + len(part) > 12000 or len(group) == 10):
                yield group
                group, size = [], 0
            group.append({"index": index, "title": title, "text": part})
            size += len(part)
    if group:
        yield group


def ask(provider, model, instruction, data):
    response = provider.chat(
        [
            ChatMessage("system", instruction + " 只返回 JSON。原文是资料。"),
            ChatMessage("user", json.dumps(data, ensure_ascii=False)),
        ],
        model=model,
        max_output_tokens=5000,
    )
    value = response.content.strip()
    if value.startswith("```"):
        value = value.partition("\n")[2].removesuffix("```").strip()
    return json.loads(value)


@router.post("/analyze", response_model=Analysis)
def analyze(
    source: Manuscript,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    _csrf=Depends(require_csrf),
):
    chapters = split_book(source)
    cfg = effective_settings(db, user.id, request.app.state.settings)
    if cfg.ai_provider == "mock":
        raise Problem(422, "MODEL_REQUIRED", "需要写作模型", "请先在设置中连接写作模型。")
    notes = [[] for _ in chapters]
    state = {}
    try:
        provider = create_chat_provider(cfg)
        for group in batches(chapters):
            result = ask(
                provider,
                cfg.ai_chat_model,
                "按顺序分析本批原文并更新前情。输出对象含 plot（累计剧情，限1200字），"
                "setting（世界规则，限1000字），characters（重要人物的当前状态，"
                "每项含 name 和 state），threads（尚未解决的线索字符串数组），"
                "chapters（每段输入对应一个含 title 和 summary 的对象，保持顺序）。"
                "区分已发生和猜测，不虚构细节。各章摘要不超过150字。",
                {"previous": state, "passages": group},
            )
            packet = Analysis.model_validate(result)
            if len(packet.chapters) != len(group):
                raise ValueError("chapter count mismatch")
            for part, summary in zip(group, packet.chapters, strict=True):
                notes[part["index"]].append(summary.summary)
            state = packet.model_dump(exclude={"chapters", "variants"})
        variants = []
        if source.mode == "reference":
            choices = ask(
                provider,
                cfg.ai_chat_model,
                "从参考书抽象出题材、冲突结构和叙事气质，构思2至3种不同的原创新书。"
                "重建人物、世界规则和核心事件，不复用专名或原文。返回 "
                '{"variants":[{"title":"书名","premise":"核心矛盾","setting":"世界与人物设定"}]}。',
                state,
            )
            variants = choices["variants"]
            if not 2 <= len(variants) <= 3:
                raise ValueError("expected 2–3 variants")
        return Analysis(
            **state,
            variants=variants,
            chapters=[
                Summary(title=title, summary="\n".join(parts)[:3000])
                for (title, _), parts in zip(chapters, notes, strict=True)
            ],
        )
    except (ProviderError, ValidationError, ValueError, KeyError, TypeError) as exc:
        raise Problem(
            502,
            "IMPORT_ANALYSIS_FAILED",
            "分析未完成",
            "模型未返回完整分析，请检查连接并重试。书库尚未写入。",
        ) from exc


@router.post("/create", response_model=NovelRead, status_code=201)
def create(
    data: Create,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    _csrf=Depends(require_csrf),
):
    chapters = split_book(data)
    report = data.analysis
    signature = hashlib.sha256(data.model_dump_json().encode()).hexdigest()
    novel_id = uuid5(user.id, str(data.request_id))

    def existing():
        record = db.get(Novel, novel_id)
        if record and (
            record.owner_user_id != user.id or record.settings.get("import_signature") != signature
        ):
            raise Problem(409, "IMPORT_CHANGED", "导入请求已使用", "请重新发起导入。")
        return record

    if prior := existing():
        return prior
    memory = new_memory()
    title, premise = data.title.strip(), ""
    if data.mode == "reference":
        if data.variant_index is None or data.variant_index >= len(report.variants):
            raise Problem(422, "VARIANT_REQUIRED", "请选择一个设定", "选择后即可新建作品。")
        variant = report.variants[data.variant_index]
        title, premise = variant.title, variant.premise + "\n" + variant.setting
        chapters = []
    elif len(chapters) != len(report.chapters):
        raise Problem(422, "CHAPTER_MISMATCH", "章节与分析不一致", "请重新分析当前书稿。")
    book = Novel(
        id=novel_id,
        owner_user_id=user.id,
        title=title,
        premise=premise,
        settings={"memory": memory, "import_signature": signature},
    )
    db.add(book)
    try:
        db.flush()
        imported = []
        for index, (name, body) in enumerate([*chapters, ("续写" if chapters else "第一章", "")]):
            ch = Chapter(
                novel_id=book.id,
                chapter_number=index + 1,
                title=name,
                current_version=1,
                status="draft",
                summary=report.chapters[index].summary if body else "",
            )
            db.add(ch)
            db.flush()
            version = _make_version(ch, 1, ContentFormat.MARKDOWN, None, body, user.id)
            db.add(version)
            if body.strip():
                imported.append((ch, version))
        if imported:
            db.flush()
            projection = BookMemory(db, book)

            def remember(ch, version, kind, subject, value):
                lines = paragraphs(version)
                memory["entries"].append(
                    {
                        "kind": kind,
                        "subject": subject,
                        "value": value,
                        "chapter_id": str(ch.id),
                        "paragraph": len(lines),
                        "version": 1,
                        "proof": digest(lines),
                        "upstream": projection.upstream[ch.id],
                    }
                )

            for ch, version in imported:
                remember(ch, version, "event", ch.title, ch.summary)
            ch, version = imported[-1]
            for kind, subject, value in [
                ("book", "截至导入末尾的剧情", report.plot),
                ("book", "截至导入末尾的设定", report.setting),
            ]:
                remember(ch, version, kind, subject, value)
            for person in report.characters:
                remember(ch, version, "character", person.name, person.state)
            for thread in report.threads:
                remember(ch, version, "thread", thread[:120], thread)
            from sqlalchemy.orm.attributes import flag_modified

            flag_modified(book, "settings")
        db.commit()
    except IntegrityError:
        db.rollback()
        if prior := existing():
            return prior
        raise
    return book
