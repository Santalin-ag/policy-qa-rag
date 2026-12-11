# Policy & Contract Q&A

Ask questions about policies and contracts and receive concise answers tied to verbatim page citations. If the selected document does not contain a sufficiently similar passage, the retrieval gate declines before calling the language model.

## How it works

1. **Ingest:** PyMuPDF extracts text page by page. `tiktoken` splits it into overlapping chunks of about 500 tokens while preserving 1-indexed page numbers.
2. **Retrieve locally:** `sentence-transformers` creates normalized `all-MiniLM-L6-v2` embeddings on CPU. FAISS `IndexFlatIP` searches document-scoped vectors, with inner product serving as cosine similarity.
3. **Answer with evidence:** Results below the 0.32 similarity threshold are declined. Otherwise, the top five passages are sent with the question to Google Gemini, which returns structured JSON. The backend checks citations against retrieved text before returning an answer.

Embeddings and FAISS indexes are local. For questions that pass the retrieval gate, the question and retrieved passages are sent to the Gemini API for generation. Keep `GEMINI_API_KEY` in the backend environment file; never put it in a `VITE_*` variable or frontend code. Real `.env` files, local indexes, and generated frontend assets are ignored by Git.

## Stack

- **Backend:** Python 3.10+, FastAPI, Pydantic v2, Uvicorn, PyMuPDF, tiktoken, Sentence Transformers, FAISS CPU, Google `google-genai` SDK
- **Frontend:** React, Vite, Tailwind CSS, lucide-react
- **Defaults:** `gemini-2.5-flash`, `all-MiniLM-L6-v2`, similarity threshold `0.32`, top K `5`

## Quick start

### 1. Configure and run the backend

From the repository root, create a virtual environment and install dependencies:

```sh
python -m venv .venv
```

Activate it (`.venv\Scripts\Activate.ps1` in Windows PowerShell, or `source .venv/bin/activate` on macOS/Linux), then run:

```sh
python -m pip install --upgrade pip
python -m pip install -r backend/requirements.txt
```

Copy `backend/.env.example` to `backend/.env` and set `GEMINI_API_KEY` there. The key is required for generation; local document indexing and retrieval use the configured local embedding model. Start the API from the repository root:

```sh
python -m uvicorn backend.main:app --reload --host 127.0.0.1 --port 8000
```

The first run may download the embedding model. Check the API at [`http://localhost:8000/api/health`](http://localhost:8000/api/health).

### 2. Run the frontend

In another terminal:

```sh
cd frontend
pnpm install
pnpm run dev
```

Open [`http://localhost:5173`](http://localhost:5173). The UI uses the backend at `http://localhost:8000` by default; set `VITE_API_BASE_URL` in `frontend/.env` to override it.

### 3. Run the evaluation suite

With the backend running and `GEMINI_API_KEY` configured, run from the repository root:

```sh
python backend/eval/run_eval.py
```

The script indexes any missing PDFs from `sample_docs/`, runs the 15 questions through the HTTP API with a three-second pause between requests, and writes `backend/eval/results.json`. The report is served to the frontend by `GET /api/eval-results`.

## API

| Endpoint | Purpose |
| --- | --- |
| `GET /api/health` | Backend, embedding model, and Gemini model status |
| `POST /api/upload` | Upload, parse, embed, and index a PDF |
| `GET /api/documents` | List indexed documents |
| `DELETE /api/documents/{doc_id}` | Remove a document and its index |
| `POST /api/ask` | Ask a question against one document and return grounded citations |
| `GET /api/eval-results` | Read the latest evaluation report |

## Evaluation snapshot

The checked-in 15-question run passed all expected decisions:

| Metric | Result |
| --- | ---: |
| Answerable accuracy | **10/10 (100%)** |
| Out-of-scope questions declined | **5/5** |
| Hallucination rate | **0.00%** |

The evaluation report includes per-question decisions, similarity scores, latency, and citation previews. Re-run the suite to refresh its results.
