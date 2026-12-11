"""Pydantic API and Gemini response schemas."""

from pydantic import BaseModel, Field, field_validator


class HealthResponse(BaseModel):
    status: str
    embedding_model: str
    gemini_model: str


class UploadResponse(BaseModel):
    doc_id: str
    filename: str
    page_count: int
    chunk_count: int
    status: str = "indexed"


class DocumentResponse(BaseModel):
    doc_id: str
    filename: str
    page_count: int
    chunk_count: int
    uploaded_at: str


class DeleteResponse(BaseModel):
    doc_id: str
    status: str = "deleted"


class AskRequest(BaseModel):
    doc_id: str = Field(min_length=1)
    question: str = Field(min_length=1, max_length=4000)

    @field_validator("doc_id", "question")
    @classmethod
    def strip_required_text(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("This field cannot be blank.")
        return value


class Source(BaseModel):
    page_number: int
    quote: str
    full_chunk: str
    similarity: float


class AskResponse(BaseModel):
    found: bool
    answer: str
    reason: str | None = None
    sources: list[Source] = Field(default_factory=list)
    latency_ms: int = 0
    top_score: float = 0.0


class GeneratedCitation(BaseModel):
    page_number: int
    quote: str
    similarity: float


class GroundedAnswer(BaseModel):
    """Strict structured response expected from Gemini."""

    found: bool
    answer: str
    citations: list[GeneratedCitation]
