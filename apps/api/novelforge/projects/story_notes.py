from typing import Literal

from pydantic import BaseModel, Field

Topic = Literal["seed", "interest", "cause", "arc", "opening", "next"]


class StoryNote(BaseModel):
    topic: Topic
    question: str = Field(min_length=1, max_length=500)
    answer: str = Field(min_length=1, max_length=3000)
    origin: Literal["author", "suggestion"]
    review: bool = False


class StoryGuide(BaseModel):
    revision: int = Field(default=0, ge=0)
    notes: list[StoryNote] = Field(default_factory=list, max_length=300)
