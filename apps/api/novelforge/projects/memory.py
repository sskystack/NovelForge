"""Named memory documents and the point-in-manuscript projection of their evidence."""

import hashlib
import json
import re
from functools import cached_property
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from novelforge.canon.models import CanonStatus, Character, CharacterState, StoryEvent
from novelforge.planning.models import Chapter, ChapterVersion, ContentFormat
from novelforge.projects.models import Novel

Kind = Literal["book", "character", "chapter", "event", "thread"]
FILES = {
    "book": "全书状态.md",
    "character": "人物状态.md",
    "chapter": "章节状态.md",
    "event": "事件时间线.md",
    "thread": "伏笔与待解问题.md",
    "paragraph": "段落索引.jsonl",
}


def new_memory():
    return {
        "files": {
            name: ("# " + name[:-3] + "\n\n" if key != "paragraph" else "")
            for key, name in FILES.items()
        },
        "entries": [],
    }


class Position(BaseModel):
    # Zero-based count of completed non-empty paragraphs before the active line.
    before: int = Field(ge=0, le=1_000_000)
    digest: str = Field(pattern=r"^[a-f0-9]{64}$")
    stable_before: int = Field(default=0, ge=0, le=1_000_000)
    stable_digest: str | None = Field(default=None, pattern=r"^[a-f0-9]{64}$")
    nearby: str = Field(default="", max_length=2000)


class MemoryEntry(BaseModel):
    kind: Kind
    subject: str = Field(min_length=1, max_length=120)
    value: str = Field(min_length=1, max_length=600)
    paragraph: int = Field(ge=1)
    version: int = Field(ge=1)


def digest(lines: list[str]) -> str:
    return hashlib.sha256("\n".join(lines).encode()).hexdigest()


def paragraphs(version: ChapterVersion | None) -> list[str]:
    if not version:
        return []
    if version.content_format == ContentFormat.MARKDOWN:
        text = version.markdown or ""
    else:
        blocks = []

        def inline(node):
            if node.get("type") == "hardBreak":
                return "\n"
            return node.get("text", "") + "".join(inline(c) for c in node.get("content", []))

        def visit(node):
            if node.get("type") in {"paragraph", "heading", "codeBlock"}:
                blocks.append(inline(node))
            else:
                for child in node.get("content", []):
                    visit(child)

        visit(version.tiptap_json or {})
        text = "\n".join(blocks)
    return [line.strip() for line in text.split("\n") if line.strip()]


class BookMemory:
    def __init__(self, db: Session, novel: Novel):
        self.db = db
        self.novel = novel
        self.store = novel.settings.get("memory", new_memory())
        self._lines: dict[UUID, list[str]] = {}

    @cached_property
    def chapters(self):
        return list(
            self.db.scalars(
                select(Chapter)
                .where(Chapter.novel_id == self.novel.id)
                .order_by(
                    Chapter.chapter_number.asc().nulls_last(),
                    Chapter.story_order.asc().nulls_last(),
                    Chapter.created_at,
                    Chapter.id,
                )
            )
        )

    @cached_property
    def upstream(self):
        # Numbers and chapter versions survive archive ID remapping. Reordering or
        # revising an upstream chapter reopens downstream decisions for review.
        chain = hashlib.sha256()
        signatures = {}
        for chapter in self.chapters:
            signatures[chapter.id] = chain.hexdigest()
            chain.update(
                json.dumps(
                    [
                        chapter.chapter_number,
                        str(chapter.story_order),
                        chapter.title,
                        chapter.current_version,
                    ]
                ).encode()
            )
            chain.update(b"\n")
        return signatures

    def lines(self, chapter):
        if chapter.id not in self._lines:
            version = self.db.scalar(
                select(ChapterVersion).where(
                    ChapterVersion.chapter_id == chapter.id,
                    ChapterVersion.version_number == chapter.current_version,
                )
            )
            self._lines[chapter.id] = paragraphs(version)
        return self._lines[chapter.id]

    def end_position(self, chapter):
        lines = self.lines(chapter)
        return Position(before=len(lines), digest=digest(lines), nearby="")

    def records(self, chapters, target=None, cutoff=0):
        by_id = {str(c.id): (i, c) for i, c in enumerate(chapters)}
        records = []
        for entry in self.store["entries"]:
            source = by_id.get(entry["chapter_id"])
            if source is None:
                continue
            rank, chapter = source
            number = entry["paragraph"]
            if target and chapter.id == target.id and number > cutoff:
                continue
            lines = self.lines(chapter)
            valid = number <= len(lines) and digest(lines[:number]) == entry["proof"]
            valid = (
                valid
                and entry.get("upstream", self.upstream[chapter.id]) == self.upstream[chapter.id]
            )
            records.append((rank, number, entry, valid, chapter))
        return sorted(records, key=lambda row: row[:2])

    def intent(self):
        notes = self.novel.settings.get("story_guide", {}).get("notes", [])
        # These are design intentions, never facts known by a character.
        return [n["answer"] for n in notes if not n["review"] and n["topic"] in {"seed", "arc"}][
            -4:
        ]

    def recall(self, earlier, chapter, cutoff, query, *, include_locations=False):
        # Look up earlier manuscript evidence without model calls or pre-built embeddings.
        # Approved names/aliases take precedence over the most recent repeated phrases.
        tail = query[-400:]
        if not tail.strip():
            return []
        names = []
        for name, aliases in self.db.execute(
            select(Character.name, Character.aliases).where(
                Character.novel_id == self.novel.id, Character.canon_status == CanonStatus.CANON
            )
        ):
            names.extend(n for n in [name, *aliases] if n and n in tail)
        phrases = []
        for token in re.findall(r"[一-鿿]{2,}|[a-zA-Z0-9]{4,}", tail):
            if re.fullmatch(r"[一-鿿]+", token):
                size = min(4, len(token))
                phrases.extend(token[i : i + size] for i in range(len(token) - size + 1))
            else:
                phrases.append(token)
        keys = list(dict.fromkeys([*names, *reversed(phrases)]))[:10]
        if not keys:
            return []
        candidates = []
        if earlier:
            eligible = {c.id: c for c in earlier}
            # Joining the current version excludes superseded prose before scoring.
            versions = self.db.scalars(
                select(ChapterVersion)
                .join(
                    Chapter,
                    (Chapter.id == ChapterVersion.chapter_id)
                    & (Chapter.current_version == ChapterVersion.version_number),
                )
                .where(
                    Chapter.novel_id == self.novel.id,
                    or_(*(ChapterVersion.plain_text.contains(k, autoescape=True) for k in keys)),
                )
            )
            for version in versions:
                src = eligible.get(version.chapter_id)
                if src:
                    candidates.append((src, paragraphs(version)))
        candidates.append((chapter, self.lines(chapter)[:cutoff]))
        hits = []
        for src, lines in candidates:
            for i, text in enumerate(lines, 1):
                score = sum(4 if key in names else 1 for key in keys if key in text)
                if score:
                    hits.append((score, src.title, i, text[:350], str(src.id)))
        return [
            {
                "source": f"{title} · 第{i}段",
                "text": line,
                **({"chapter_id": chapter_id, "paragraph": i} if include_locations else {}),
            }
            for _, title, i, line, chapter_id in sorted(
                hits, key=lambda hit: hit[:4], reverse=True
            )[:4]
        ]

    def packet(self, chapter, pos: Position, *, include_locations=False):
        rank = next(i for i, c in enumerate(self.chapters) if c.id == chapter.id)
        lines = self.lines(chapter)
        matched = pos.before <= len(lines) and digest(lines[: pos.before]) == pos.digest
        cutoff = pos.before if matched else 0
        if not matched and pos.stable_before <= min(pos.before, len(lines)):
            if pos.stable_digest == digest(lines[: pos.stable_before]):
                cutoff = pos.stable_before
        earlier = self.chapters[:rank]
        seen = self.records([*earlier, chapter], chapter, cutoff)
        facts = {}
        for _, number, entry, valid, origin in seen:
            if valid:
                key = (entry["kind"], entry["subject"])
                if entry["kind"] == "chapter" and origin.id != chapter.id:
                    continue
                facts.pop(key, None)
                facts[key] = {
                    "kind": entry["kind"],
                    "subject": entry["subject"],
                    "value": entry["value"],
                    "source": f"{origin.title} · 第{number}段",
                }
                if include_locations:
                    facts[key].update(
                        chapter_id=str(origin.id),
                        paragraph=number,
                        source_excerpt=self.lines(origin)[number - 1][:350],
                    )
        previous = [
            {
                "source": c.title,
                "text": "\n".join(self.lines(c)[-3:])[-700:],
                **({"chapter_id": str(c.id)} if include_locations else {}),
            }
            for c in earlier[-2:]
        ]
        # Untimed character biographies may contain later revelations. Here we use only
        # approved states whose effective time and source precede this chapter.
        timed = []
        if chapter.story_order is not None:
            states = self.db.execute(
                select(Character.name, CharacterState, StoryEvent)
                .join(CharacterState, CharacterState.character_id == Character.id)
                .outerjoin(StoryEvent, StoryEvent.id == CharacterState.source_event_id)
                .where(
                    Character.novel_id == self.novel.id,
                    CharacterState.canon_status == CanonStatus.CANON,
                    CharacterState.story_order < chapter.story_order,
                    (CharacterState.valid_to_order.is_(None))
                    | (chapter.story_order < CharacterState.valid_to_order),
                )
                .order_by(CharacterState.story_order.desc(), CharacterState.id)
            )
            known = set()
            prior_ids = {c.id for c in earlier}
            for name, state, event in states:
                if state.character_id in known or (
                    event and event.source_chapter_id not in prior_ids
                ):
                    continue
                known.add(state.character_id)
                timed.append(
                    {"name": name, "state": str(state.state)[:500], "order": str(state.story_order)}
                )
                if len(timed) >= 24:
                    break
        return {
            "chapter": chapter.title,
            "paragraph": pos.before + 1,
            "prefix_matches": matched,
            "author_intent": [self.novel.premise[:500], *self.intent()][:5],
            "facts": list(facts.values())[-60:],
            "character_states": timed,
            "previous_chapters": previous,
            "earlier_evidence": self.recall(
                earlier, chapter, cutoff, pos.nearby, include_locations=include_locations
            ),
            "preceding_text": pos.nearby,
        }

    def documents(self):
        # Fetch current bodies in one query when publishing a whole book.
        versions = self.db.scalars(
            select(ChapterVersion)
            .join(
                Chapter,
                (Chapter.id == ChapterVersion.chapter_id)
                & (Chapter.current_version == ChapterVersion.version_number),
            )
            .where(Chapter.novel_id == self.novel.id)
        )
        self._lines.update({v.chapter_id: paragraphs(v) for v in versions})
        rows = {key: [] for key in FILES}
        rows["book"] = [self.novel.title, self.novel.premise, *self.intent()]
        for name, state in self.db.execute(
            select(Character.name, CharacterState)
            .join(CharacterState, CharacterState.character_id == Character.id)
            .where(
                Character.novel_id == self.novel.id,
                CharacterState.canon_status == CanonStatus.CANON,
            )
            .order_by(CharacterState.story_order, CharacterState.id)
        ):
            rows["character"].append(f"{name} · 故事时间 {state.story_order} · {state.state}")
        for event in self.db.scalars(
            select(StoryEvent)
            .where(
                StoryEvent.novel_id == self.novel.id, StoryEvent.canon_status == CanonStatus.CANON
            )
            .order_by(StoryEvent.story_order)
        ):
            rows["event"].append(f"{event.story_order} · {event.title}　{event.description}")
        for chapter in self.chapters:
            lines = self.lines(chapter)
            rows["chapter"].append(
                f"{chapter.title} · v{chapter.current_version} · {len(lines)} 段"
            )
            if chapter.summary:
                rows["chapter"].append(chapter.summary)
            if chapter.id == self.chapters[0].id:
                goal = self.novel.writing_preferences.get("first_chapter_goal")
                if isinstance(goal, str) and goal:
                    rows["chapter"].append("开篇计划：" + goal)
            for i, line in enumerate(lines, 1):
                rows["paragraph"].append(
                    json.dumps(
                        {
                            "chapter": str(chapter.id),
                            "title": chapter.title,
                            "version": chapter.current_version,
                            "paragraph": i,
                            "text": line,
                        },
                        ensure_ascii=False,
                    )
                )
        for _, number, entry, valid, chapter in self.records(self.chapters):
            label = "" if valid else "〔来源已改，待核对〕"
            rows[entry["kind"]].append(
                f"{label}{entry['subject']}：{entry['value']}（{chapter.title} · 第{number}段）"
            )
        return {
            name: self.store["files"][name] + "\n".join(filter(None, rows[key]))
            for key, name in FILES.items()
        }
