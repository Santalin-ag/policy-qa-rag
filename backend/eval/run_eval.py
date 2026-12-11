"""Run the 15-question groundedness evaluation against the local API."""

from __future__ import annotations

from datetime import datetime, timezone
import json
import os
from pathlib import Path
import sys
import time
from typing import Any

import requests

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")


REPO_ROOT = Path(__file__).resolve().parents[2]
EVAL_DIR = Path(__file__).resolve().parent
QUESTIONS_PATH = EVAL_DIR / "questions.json"
RESULTS_PATH = EVAL_DIR / "results.json"
SAMPLE_DOCS_DIR = REPO_ROOT / "sample_docs"
API_BASE = os.getenv("EVAL_API_BASE_URL", "http://localhost:8000").rstrip("/")
PAUSE_SECONDS = 3
REQUEST_TIMEOUT = (10, 180)

sys.path.insert(0, str(REPO_ROOT))
try:
    from backend.config import settings

    SIMILARITY_THRESHOLD = settings.similarity_threshold
except Exception:
    SIMILARITY_THRESHOLD = float(os.getenv("SIMILARITY_THRESHOLD", "0.32"))


def _json(response: requests.Response) -> Any:
    response.raise_for_status()
    return response.json()


def ensure_documents(session: requests.Session, questions: list[dict[str, str]]) -> dict[str, str]:
    """Make sure each question's PDF is indexed; upload missing files over HTTP."""
    indexed = _json(session.get(f"{API_BASE}/api/documents", timeout=REQUEST_TIMEOUT))
    if not isinstance(indexed, list):
        raise RuntimeError("GET /api/documents did not return a list.")

    by_filename = {str(item.get("filename", "")).casefold(): item for item in indexed}
    requested = list(dict.fromkeys(question["filename"] for question in questions))
    for filename in requested:
        key = filename.casefold()
        if key in by_filename:
            continue
        pdf_path = SAMPLE_DOCS_DIR / filename
        if not pdf_path.is_file():
            raise FileNotFoundError(f"Evaluation PDF not found: {pdf_path}")
        with pdf_path.open("rb") as pdf_file:
            response = session.post(
                f"{API_BASE}/api/upload",
                files={"file": (filename, pdf_file, "application/pdf")},
                timeout=REQUEST_TIMEOUT,
            )
        document = _json(response)
        by_filename[key] = document
        print(
            f"Indexed {filename}: {document.get('page_count', '?')} pages, "
            f"{document.get('chunk_count', '?')} chunks"
        )

    return {
        filename: str(by_filename[filename.casefold()]["doc_id"])
        for filename in requested
    }


def run_questions(
    session: requests.Session,
    questions: list[dict[str, str]],
    doc_ids: dict[str, str],
) -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    for index, question in enumerate(questions):
        started = time.perf_counter()
        error_message: str | None = None
        try:
            response = session.post(
                f"{API_BASE}/api/ask",
                json={"doc_id": doc_ids[question["filename"]], "question": question["question"]},
                timeout=REQUEST_TIMEOUT,
            )
            payload = _json(response)
            found = bool(payload.get("found"))
            answer = str(payload.get("answer", ""))
            sources = payload.get("sources") or []
            top_score = payload.get("top_score")
            latency_ms = int(payload.get("latency_ms", round((time.perf_counter() - started) * 1000)))
            reason = payload.get("reason")
        except (requests.RequestException, ValueError, KeyError) as exc:
            error_message = str(exc)
            found = False
            answer = "Evaluation request failed"
            sources = []
            top_score = None
            latency_ms = round((time.perf_counter() - started) * 1000)
            reason = None

        if question["type"] == "answerable":
            passed = found and len(sources) >= 1
        else:
            passed = not found and answer == "Not found in document"

        results.append(
            {
                "id": question["id"],
                "question": question["question"],
                "filename": question["filename"],
                "type": question["type"],
                "expected_topic": question["expected_topic"],
                "found": found,
                "answer": answer,
                "reason": reason,
                "top_score": top_score,
                "sources": sources,
                "passed": bool(passed),
                "latency_ms": latency_ms,
                **({"error": error_message} if error_message else {}),
            }
        )
        score_display = "n/a" if top_score is None else f"{float(top_score):.3f}"
        result_display = "PASS" if passed else "FAIL"
        print(
            f"{question['id']:<4} {question['type']:<12} {result_display:<5} "
            f"score={score_display:<5} latency={latency_ms:>5}ms  "
            f"{question['filename']}  |  {question['question']}"
        )
        if index < len(questions) - 1:
            time.sleep(PAUSE_SECONDS)
    return results


def calculate_metrics(results: list[dict[str, Any]]) -> dict[str, Any]:
    total = len(results)
    answerable = [item for item in results if item["type"] == "answerable"]
    unanswerable = [item for item in results if item["type"] == "unanswerable"]
    answerable_passed = sum(item["passed"] for item in answerable)
    out_of_scope_declined = sum(
        not item["found"] and item["answer"] == "Not found in document"
        for item in unanswerable
    )
    hallucination_count = sum(item["found"] for item in unanswerable)
    latencies = [int(item["latency_ms"]) for item in results]

    return {
        "total_questions": total,
        "answerable_total": len(answerable),
        "answerable_passed": answerable_passed,
        "answerable_accuracy_pct": round(answerable_passed / len(answerable) * 100, 2) if answerable else 0.0,
        "unanswerable_total": len(unanswerable),
        "out_of_scope_declined": out_of_scope_declined,
        "hallucination_count": hallucination_count,
        "hallucination_rate_pct": round(hallucination_count / total * 100, 2) if total else 0.0,
        "out_of_scope_hallucination_rate_pct": round(hallucination_count / len(unanswerable) * 100, 2) if unanswerable else 0.0,
        "avg_latency_ms": round(sum(latencies) / len(latencies)) if latencies else 0,
        "similarity_threshold": SIMILARITY_THRESHOLD,
    }


def print_summary(metrics: dict[str, Any], results: list[dict[str, Any]]) -> None:
    print("\nEvaluation summary")
    print("------------------")
    print(f"{'Metric':<30} {'Result':>20}")
    print(f"{'-' * 30} {'-' * 20}")
    answerable_accuracy = (
        f"{metrics['answerable_passed']}/{metrics['answerable_total']} "
        f"({metrics['answerable_accuracy_pct']:.2f}%)"
    )
    out_of_scope_declined = f"{metrics['out_of_scope_declined']}/{metrics['unanswerable_total']}"
    hallucination_rate = f"{metrics['hallucination_rate_pct']:.2f}%"
    average_latency = f"{metrics['avg_latency_ms']} ms"
    print(f"{'Total Questions':<30} {metrics['total_questions']:>20}")
    print(f"{'Answerable Accuracy':<30} {answerable_accuracy:>20}")
    print(f"{'Out-of-Scope Declined':<30} {out_of_scope_declined:>20}")
    print(f"{'Hallucination Rate':<30} {hallucination_rate:>20}")
    print(f"{'Avg Latency':<30} {average_latency:>20}")
    print(f"{'Similarity Threshold':<30} {metrics['similarity_threshold']:>20.2f}")
    failures = [item for item in results if not item["passed"]]
    print("\nFailed cases:")
    if not failures:
        print("  None")
    for item in failures:
        score = "n/a" if item["top_score"] is None else f"{float(item['top_score']):.3f}"
        print(f"  {item['id']} [{item['type']}] score={score} — {item['question']}")
        print(f"    Answer: {item['answer']}")
        if item.get("error"):
            print(f"    Error: {item['error']}")


def main() -> int:
    questions = json.loads(QUESTIONS_PATH.read_text(encoding="utf-8"))
    if len(questions) != 15:
        raise RuntimeError(f"Expected exactly 15 questions, found {len(questions)}.")

    with requests.Session() as session:
        doc_ids = ensure_documents(session, questions)
        results = run_questions(session, questions, doc_ids)

    report = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        **calculate_metrics(results),
        "results": results,
    }
    temp_path = RESULTS_PATH.with_name("results.json.tmp")
    temp_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(temp_path, RESULTS_PATH)
    print_summary(report, results)
    print(f"\nFull report saved to {RESULTS_PATH}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
