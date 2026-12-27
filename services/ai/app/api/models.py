"""Pydantic mirrors of the internal contracts. The contract test keeps both sides equal."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, frozen=True)


class SkeletonStreamRequest(Strict):
    job_id: Annotated[str, Field(pattern=r"^skj_[0-9a-f]{32}$")]
    user_ref: Annotated[str, Field(pattern=r"^usr_[0-9a-f]{64}$")]
    pace: Literal["normal", "slow"]
    resume_from_index: Annotated[int, Field(ge=0, le=3)]


class TopicCheckRequest(Strict):
    text: Annotated[str, Field(min_length=15, max_length=200)]
    language: Literal["en", "hi", "hi-Latn"]
    user_ref: Annotated[str, Field(pattern=r"^usr_[0-9a-f]{64}$")]


class StageLine(Strict):
    type: Literal["stage"] = "stage"
    stage: Literal["generating_response"] = "generating_response"


class SentenceLine(Strict):
    type: Literal["reply.sentence"] = "reply.sentence"
    index: Annotated[int, Field(ge=0, le=2)]
    text: Annotated[str, Field(min_length=1, max_length=500)]


class ErrorLine(Strict):
    type: Literal["error"] = "error"
    code: Literal["LLM_FAILED"] = "LLM_FAILED"
    retryable: bool = True


class DoneLine(Strict):
    type: Literal["done"] = "done"


SkeletonLine = Annotated[StageLine | SentenceLine | ErrorLine | DoneLine, Field(discriminator="type")]
