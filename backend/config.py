"""Application configuration loaded from environment variables and .env."""

from dataclasses import dataclass
from pathlib import Path
import os

from dotenv import load_dotenv


BACKEND_DIR = Path(__file__).resolve().parent
load_dotenv(BACKEND_DIR / ".env")


@dataclass(frozen=True, slots=True)
class Settings:
    gemini_api_key: str | None = os.getenv("GEMINI_API_KEY") or None
    gemini_model: str = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
    similarity_threshold: float = float(os.getenv("SIMILARITY_THRESHOLD", "0.32"))
    top_k: int = int(os.getenv("TOP_K", "5"))
    embedding_model: str = os.getenv("EMBEDDING_MODEL", "all-MiniLM-L6-v2")
    storage_dir: Path = Path(os.getenv("STORAGE_DIR", "storage"))
    max_upload_mb: int = int(os.getenv("MAX_UPLOAD_MB", "25"))

    def __post_init__(self) -> None:
        if not 0.0 <= self.similarity_threshold <= 1.0:
            raise ValueError("SIMILARITY_THRESHOLD must be between 0 and 1.")
        if self.top_k < 1:
            raise ValueError("TOP_K must be at least 1.")
        if self.max_upload_mb < 1:
            raise ValueError("MAX_UPLOAD_MB must be at least 1.")
        if not self.storage_dir.is_absolute():
            object.__setattr__(self, "storage_dir", BACKEND_DIR / self.storage_dir)


settings = Settings()
