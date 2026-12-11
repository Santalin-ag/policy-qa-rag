# Policy & Contract Q&A backend

## Setup (PowerShell)

From the repository root, with Python 3.10 or newer installed:

```powershell
py -3.11 -m venv backend\.venv
backend\.venv\Scripts\python -m pip install --upgrade pip
backend\.venv\Scripts\python -m pip install -r backend\requirements.txt
Copy-Item backend\.env.example backend\.env
```

Set `GEMINI_API_KEY` in `backend\.env` to enable answer generation. The embedding
model is downloaded on first startup and runs locally on CPU. Start the API from
the repository root:

```powershell
backend\.venv\Scripts\python -m uvicorn backend.main:app --reload --host 127.0.0.1 --port 8000
```

The API health endpoint is `http://localhost:8000/api/health`. FAISS indexes and
document metadata are stored under `backend/storage/` by default. The first run
needs internet access to download the Python packages and embedding model.
