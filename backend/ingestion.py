"""PDF text extraction and page-preserving token chunking."""

from __future__ import annotations

from typing import Any
from uuid import uuid4

import fitz
import tiktoken


CHUNK_TOKENS = 500
CHUNK_OVERLAP = 80


def extract_pdf_pages(pdf_bytes: bytes) -> tuple[int, list[tuple[int, str]]]:
    """Return the PDF page count and non-empty page text with 1-indexed pages."""
    if not pdf_bytes:
        raise ValueError("The uploaded PDF is empty.")

    try:
        with fitz.open(stream=pdf_bytes, filetype="pdf") as pdf:
            if pdf.needs_pass:
                raise ValueError("Password-protected PDFs are not supported.")
            page_count = pdf.page_count
            pages = [
                (page_number, text)
                for page_number, page in enumerate(pdf, start=1)
                if (text := page.get_text("text")).strip()
            ]
    except ValueError:
        raise
    except Exception as exc:
        raise ValueError("The uploaded file could not be read as a PDF.") from exc

    if page_count < 1:
        raise ValueError("The uploaded PDF has no pages.")
    return page_count, pages


def chunk_pages(
    pages: list[tuple[int, str]],
    *,
    doc_id: str,
    filename: str,
    chunk_tokens: int = CHUNK_TOKENS,
    overlap_tokens: int = CHUNK_OVERLAP,
) -> list[dict[str, Any]]:
    """Split each page independently into overlapping cl100k_base token windows."""
    if chunk_tokens <= 0:
        raise ValueError("chunk_tokens must be positive.")
    if overlap_tokens < 0 or overlap_tokens >= chunk_tokens:
        raise ValueError("overlap_tokens must be non-negative and smaller than chunk_tokens.")

    encoding = tiktoken.get_encoding("cl100k_base")
    stride = chunk_tokens - overlap_tokens
    chunks: list[dict[str, Any]] = []

    for page_number, page_text in pages:
        tokens = encoding.encode(page_text)
        if not tokens:
            continue
        for start in range(0, len(tokens), stride):
            window = tokens[start : start + chunk_tokens]
            if not window:
                break
            text = encoding.decode(window).strip()
            if text:
                chunks.append(
                    {
                        "chunk_id": str(uuid4()),
                        "doc_id": doc_id,
                        "filename": filename,
                        "page_number": page_number,
                        "text": text,
                        "token_count": len(window),
                    }
                )
            if start + chunk_tokens >= len(tokens):
                break

    return chunks


def ingest_pdf(pdf_bytes: bytes, *, doc_id: str, filename: str) -> tuple[int, list[dict[str, Any]]]:
    page_count, pages = extract_pdf_pages(pdf_bytes)
    return page_count, chunk_pages(pages, doc_id=doc_id, filename=filename)
