"""Publish readable desktop copies from committed SQLite data, under the user's data dir."""
import logging
import os
from pathlib import Path
from tempfile import NamedTemporaryFile
from uuid import UUID

from sqlalchemy import event
from sqlalchemy.orm import Session, sessionmaker

from novelforge.canon.models import Character, CharacterState, StoryEvent
from novelforge.planning.models import Chapter, ChapterVersion
from novelforge.projects.memory import BookMemory
from novelforge.projects.models import Novel


def publish(factory, root: Path, novel_id: UUID) -> None:
    # The macOS app can be launched twice. Read after acquiring the lock so the
    # last writer always publishes a fresh snapshot, including concurrent commits.
    import fcntl

    with factory() as db:
        owner_id = db.query(Novel.owner_user_id).filter(Novel.id == novel_id).scalar()
        if owner_id is None:
            return
    directory = root / str(owner_id) / str(novel_id)
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    with (directory / ".sync.lock").open("a") as lock, factory() as db:
        fcntl.flock(lock.fileno(), fcntl.LOCK_EX)
        novel = db.get(Novel, novel_id)
        if novel is None:
            return
        for name, content in BookMemory(db, novel).documents().items():
            target = directory / name
            data = content.encode()
            if target.exists() and target.read_bytes() == data:
                continue
            with NamedTemporaryFile(dir=directory, delete=False) as temp:
                try:
                    temp.write(data)
                    temp.flush()
                    os.replace(temp.name, target)
                finally:
                    Path(temp.name).unlink(missing_ok=True)


def enable_desktop_memory(factory: sessionmaker, root: Path) -> None:
    def sync(novel_id):
        try:
            publish(factory, root, novel_id)
        except OSError:
            logging.getLogger(__name__).warning("Memory copy pending for project %s", novel_id)

    # A sessionmaker-specific event leaves migrations, tests and web servers alone.
    @event.listens_for(factory, "after_flush")
    def track(session: Session, _context):
        ids = session.info.setdefault("memory_updates", set())
        for obj in session.new | session.dirty | session.deleted:
            if isinstance(obj, Novel):
                ids.add(obj.id)
            elif isinstance(obj, (Chapter, ChapterVersion, Character, CharacterState, StoryEvent)):
                ids.add(obj.novel_id)

    @event.listens_for(factory, "after_commit")
    def refresh(session: Session):
        for novel_id in session.info.pop("memory_updates", set()):
            sync(novel_id)

    @event.listens_for(factory, "after_rollback")
    def discard(session: Session):
        session.info.pop("memory_updates", None)
