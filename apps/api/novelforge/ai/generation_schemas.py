from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from novelforge.ai.generation_models import GenerationStatus, TaskProfile
from novelforge.projects.memory import Position


class GenerationCreate(BaseModel):
    chapter_id: UUID | None = None
    task_profile: TaskProfile = TaskProfile.WRITING
    instructions: str = Field(default="", max_length=20_000)
    model: str | None = Field(default=None, min_length=1, max_length=200)
    token_budget: int = Field(default=4000, ge=100, le=20_000)


class GenerationRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    novel_id: UUID
    chapter_id: UUID | None
    task_profile: TaskProfile
    status: GenerationStatus
    instructions: str
    model: str
    provider: str
    context_snapshot: dict
    output: dict
    error_message: str | None
    expected_version: int | None
    created_at: datetime
    updated_at: datetime


class GenerationAccept(BaseModel):
    expected_version: int = Field(ge=0)


class SelectionEditCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    chapter_id: UUID
    position: Position | None = None
    selected_text: str = Field(min_length=1, max_length=8_000)
    instructions: str = Field(min_length=1, max_length=2_000)


class SelectionEditRead(BaseModel):
    replacement: str
