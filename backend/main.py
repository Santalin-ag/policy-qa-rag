"""FastAPI application for the local policy and contract Q&A backend."""

from __future__ import annotations

from contextlib import asynccontextmanager
from datetime import datetime, timezone
import logging
import json
from pathlib import Path
from uuid import uuid4

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from .config import settings
from .ingestion import ingest_pdf
from .rag_engine import RAGEngine
from .schemas import (
    AskRequest,
    AskResponse,
    DeleteResponse,
    DocumentResponse,
    HealthResponse,
    UploadResponse,
)
from .vector_store import VectorStore


store = VectorStore(settings.storage_dir, settings.embedding_model)
engine: RAGEngine | None = None
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_: FastAPI):
    global engine
    store.initialize()
    engine = RAGEngine(store, settings)
    yield
    engine = None


app = FastAPI(
    title="Policy & Contract Q&A API",
    version="1.0.0",
    description="Citation-grounded question answering over uploaded PDF policies and contracts.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)


@app.get("/api/eval-results")
def evaluation_results() -> dict:
    results_path = Path(__file__).resolve().parent / "eval" / "results.json"
    if not results_path.is_file():
        raise HTTPException(status_code=404, detail="Evaluation results have not been generated.")
    try:
        payload = json.loads(results_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        logger.exception("Could not load evaluation results from %s", results_path)
        raise HTTPException(status_code=500, detail="Evaluation results could not be read.") from exc
    if not isinstance(payload, dict):
        raise HTTPException(status_code=500, detail="Evaluation results have an invalid format.")
    return payload


@app.get("/api/health", response_model=HealthResponse)
def health() -> HealthResponse:
    return HealthResponse(
        status="ok" if store.model is not None else "starting",
        embedding_model=settings.embedding_model if store.model is not None else "not loaded",
        gemini_model=settings.gemini_model,
    )


@app.post("/api/upload", response_model=UploadResponse)
def upload_pdf(file: UploadFile = File(...)) -> UploadResponse:
    filename = Path(file.filename or "upload.pdf").name
    if Path(filename).suffix.lower() != ".pdf":
        raise HTTPException(status_code=415, detail="Only PDF files are accepted.")

    max_bytes = settings.max_upload_mb * 1024 * 1024
    pdf_bytes = file.file.read(max_bytes + 1)
    if len(pdf_bytes) > max_bytes:
        raise HTTPException(status_code=413, detail=f"PDF exceeds the {settings.max_upload_mb} MB upload limit.")

    doc_id = str(uuid4())
    try:
        page_count, chunks = ingest_pdf(pdf_bytes, doc_id=doc_id, filename=filename)
        store.add_document(
            doc_id=doc_id,
            filename=filename,
            page_count=page_count,
            chunks=chunks,
            uploaded_at=datetime.now(timezone.utc).isoformat(),
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    finally:
        file.file.close()

    return UploadResponse(
        doc_id=doc_id,
        filename=filename,
        page_count=page_count,
        chunk_count=len(chunks),
        status="indexed",
    )


@app.get("/api/documents", response_model=list[DocumentResponse])
def list_documents() -> list[DocumentResponse]:
    return [DocumentResponse.model_validate(item) for item in store.list_documents()]


@app.delete("/api/documents/{doc_id}", response_model=DeleteResponse)
def delete_document(doc_id: str) -> DeleteResponse:
    if not store.delete_document(doc_id):
        raise HTTPException(status_code=404, detail="Document not found.")
    return DeleteResponse(doc_id=doc_id, status="deleted")


@app.post("/api/ask", response_model=AskResponse)
def ask(request: AskRequest) -> AskResponse:
    global engine
    if not store.has_document(request.doc_id):
        raise HTTPException(status_code=404, detail="Document not found.")
    if engine is None:
        raise HTTPException(status_code=503, detail="The Q&A service is still starting.")
    try:
        return engine.ask(request.doc_id, request.question.strip())
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Answer generation failed for document %s", request.doc_id)
        raise HTTPException(status_code=502, detail="The answer service could not complete the request.") from exc
