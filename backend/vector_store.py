"""CPU embeddings and persistent local FAISS indexes."""

from __future__ import annotations

import json
import os
from pathlib import Path
import threading
from typing import Any

import faiss
import numpy as np
from sentence_transformers import SentenceTransformer


class VectorStore:
    """Manage one global and one IndexFlatIP index per uploaded document."""

    def __init__(self, storage_dir: Path, model_name: str) -> None:
        self.storage_dir = Path(storage_dir)
        self.model_name = model_name
        self.metadata_path = self.storage_dir / "metadata.json"
        self.global_index_path = self.storage_dir / "global.faiss"
        self.lock = threading.RLock()
        self.model: SentenceTransformer | None = None
        self.documents: dict[str, dict[str, Any]] = {}
        self.chunks: dict[str, list[dict[str, Any]]] = {}
        self.global_order: list[tuple[str, int]] = []
        self.global_index: faiss.Index | None = None
        self.dimension = 0

    def initialize(self) -> None:
        """Load the local CPU embedding model and recover persisted indexes."""
        with self.lock:
            self.storage_dir.mkdir(parents=True, exist_ok=True)
            self.model = SentenceTransformer(self.model_name, device="cpu")
            self.dimension = int(self.model.get_sentence_embedding_dimension())
            if self.metadata_path.exists():
                self._load_metadata()
            self._repair_document_indexes()
            self._load_or_rebuild_global()

    def _ensure_ready(self) -> SentenceTransformer:
        if self.model is None:
            raise RuntimeError("The embedding model has not been initialized.")
        return self.model

    def _doc_index_path(self, doc_id: str) -> Path:
        # The API creates UUID document IDs; keeping the filename derived from that ID
        # prevents user supplied filenames from affecting storage paths.
        return self.storage_dir / f"document-{doc_id}.faiss"

    def _load_metadata(self) -> None:
        try:
            data = json.loads(self.metadata_path.read_text(encoding="utf-8"))
            self.documents = data.get("documents", {})
            self.chunks = data.get("chunks", {})
            self.global_order = [tuple(item) for item in data.get("global_order", [])]
        except (OSError, json.JSONDecodeError, TypeError) as exc:
            raise RuntimeError(f"Could not load vector metadata from {self.metadata_path}.") from exc

    def _load_or_rebuild_global(self) -> None:
        if self.global_index_path.exists():
            try:
                index = faiss.read_index(str(self.global_index_path))
                if index.d == self.dimension and index.ntotal == len(self.global_order):
                    self.global_index = index
                    return
            except Exception:
                # Rebuild from valid per-document indexes below.
                pass
        self._rebuild_global()
        self._persist()

    def _repair_document_indexes(self) -> None:
        """Re-embed a document if its local FAISS file is missing or inconsistent."""
        model = self._ensure_ready()
        for doc_id in self.documents:
            chunks = self.chunks.get(doc_id, [])
            path = self._doc_index_path(doc_id)
            valid = False
            if path.exists():
                try:
                    index = faiss.read_index(str(path))
                    valid = index.d == self.dimension and index.ntotal == len(chunks)
                except Exception:
                    valid = False
            if valid:
                continue

            texts = [chunk["text"] for chunk in chunks]
            index = faiss.IndexFlatIP(self.dimension)
            if texts:
                embeddings = model.encode(
                    texts,
                    convert_to_numpy=True,
                    normalize_embeddings=True,
                    show_progress_bar=False,
                )
                embeddings = np.asarray(embeddings, dtype=np.float32)
                norms = np.linalg.norm(embeddings, axis=1, keepdims=True)
                embeddings = np.divide(embeddings, norms, out=np.zeros_like(embeddings), where=norms > 0)
                index.add(np.ascontiguousarray(embeddings, dtype=np.float32))
            temp_path = path.with_suffix(".faiss.tmp")
            faiss.write_index(index, str(temp_path))
            os.replace(temp_path, path)

    def _read_doc_vectors(self, doc_id: str) -> np.ndarray:
        path = self._doc_index_path(doc_id)
        if not path.exists():
            return np.empty((0, self.dimension), dtype=np.float32)
        index = faiss.read_index(str(path))
        if index.d != self.dimension:
            raise RuntimeError(f"Embedding dimension mismatch in stored index for {doc_id}.")
        vectors = np.empty((index.ntotal, self.dimension), dtype=np.float32)
        if index.ntotal:
            index.reconstruct_n(0, index.ntotal, vectors)
        return vectors

    def _rebuild_global(self) -> None:
        vectors: list[np.ndarray] = []
        order: list[tuple[str, int]] = []
        for doc_id in self.documents:
            doc_vectors = self._read_doc_vectors(doc_id)
            doc_chunks = self.chunks.get(doc_id, [])
            count = min(len(doc_vectors), len(doc_chunks))
            for index in range(count):
                order.append((doc_id, index))
            if count:
                vectors.append(doc_vectors[:count])
        self.global_index = faiss.IndexFlatIP(self.dimension)
        if vectors:
            self.global_index.add(np.ascontiguousarray(np.vstack(vectors), dtype=np.float32))
        self.global_order = order

    def _persist(self) -> None:
        if self.global_index is None:
            return
        for doc_id in self.documents:
            path = self._doc_index_path(doc_id)
            if not path.exists():
                index = faiss.IndexFlatIP(self.dimension)
                # Empty per-document indexes are intentionally persisted too.
                temp_path = path.with_suffix(".faiss.tmp")
                faiss.write_index(index, str(temp_path))
                os.replace(temp_path, path)

        global_temp = self.global_index_path.with_suffix(".faiss.tmp")
        faiss.write_index(self.global_index, str(global_temp))
        os.replace(global_temp, self.global_index_path)

        metadata = {
            "documents": self.documents,
            "chunks": self.chunks,
            "global_order": self.global_order,
        }
        metadata_temp = self.metadata_path.with_suffix(".json.tmp")
        metadata_temp.write_text(json.dumps(metadata, ensure_ascii=False), encoding="utf-8")
        os.replace(metadata_temp, self.metadata_path)

    def add_document(
        self,
        *,
        doc_id: str,
        filename: str,
        page_count: int,
        chunks: list[dict[str, Any]],
        uploaded_at: str,
    ) -> None:
        with self.lock:
            model = self._ensure_ready()
            texts = [chunk["text"] for chunk in chunks]
            if texts:
                embeddings = model.encode(
                    texts,
                    convert_to_numpy=True,
                    normalize_embeddings=True,
                    show_progress_bar=False,
                )
                embeddings = np.asarray(embeddings, dtype=np.float32)
                norms = np.linalg.norm(embeddings, axis=1, keepdims=True)
                embeddings = np.divide(embeddings, norms, out=np.zeros_like(embeddings), where=norms > 0)
                doc_index = faiss.IndexFlatIP(self.dimension)
                doc_index.add(np.ascontiguousarray(embeddings, dtype=np.float32))
            else:
                doc_index = faiss.IndexFlatIP(self.dimension)

            doc_path = self._doc_index_path(doc_id)
            doc_temp = doc_path.with_suffix(".faiss.tmp")
            faiss.write_index(doc_index, str(doc_temp))
            os.replace(doc_temp, doc_path)
            self.documents[doc_id] = {
                "doc_id": doc_id,
                "filename": filename,
                "page_count": page_count,
                "chunk_count": len(chunks),
                "uploaded_at": uploaded_at,
            }
            self.chunks[doc_id] = chunks
            self._rebuild_global()
            self._persist()

    def list_documents(self) -> list[dict[str, Any]]:
        with self.lock:
            return [dict(document) for document in self.documents.values()]

    def has_document(self, doc_id: str) -> bool:
        with self.lock:
            return doc_id in self.documents

    def delete_document(self, doc_id: str) -> bool:
        with self.lock:
            if doc_id not in self.documents:
                return False
            self.documents.pop(doc_id)
            self.chunks.pop(doc_id, None)
            self._doc_index_path(doc_id).unlink(missing_ok=True)
            self._rebuild_global()
            self._persist()
            return True

    def search(self, doc_id: str, query: str, top_k: int) -> list[dict[str, Any]]:
        with self.lock:
            if doc_id not in self.documents:
                raise KeyError(doc_id)
            chunks = self.chunks.get(doc_id, [])
            index_path = self._doc_index_path(doc_id)
            if not chunks or not index_path.exists():
                return []

            model = self._ensure_ready()
            query_vector = model.encode(
                [query],
                convert_to_numpy=True,
                normalize_embeddings=True,
                show_progress_bar=False,
            )
            query_vector = np.asarray(query_vector, dtype=np.float32)
            norm = np.linalg.norm(query_vector, axis=1, keepdims=True)
            query_vector = np.divide(query_vector, norm, out=np.zeros_like(query_vector), where=norm > 0)
            doc_index = faiss.read_index(str(index_path))
            scores, indices = doc_index.search(np.ascontiguousarray(query_vector), min(top_k, len(chunks)))

            results: list[dict[str, Any]] = []
            for score, index in zip(scores[0], indices[0]):
                if index < 0:
                    continue
                result = dict(chunks[int(index)])
                # Unit normalized embeddings make inner product cosine similarity.
                result["similarity"] = float(np.clip(score, 0.0, 1.0))
                results.append(result)
            return results
