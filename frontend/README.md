# Policy & Contract Q&A frontend

The React app runs on Vite at `http://localhost:5173` and uses the FastAPI service
at `http://localhost:8000` by default.

```powershell
cd frontend
pnpm install
pnpm run dev
```

Copy `.env.example` to `.env` to override `VITE_API_BASE_URL`. The development
server connects to `/api/health`, `/api/documents`, `/api/upload`, `/api/ask`,
and `/api/eval-results` on the backend. The evaluation page shows its empty state
until that optional evaluation endpoint returns data.
