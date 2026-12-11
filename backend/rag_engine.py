"""Retrieval gate and strictly grounded Gemini answer generation."""

from __future__ import annotations

import logging
import re
from time import perf_counter
from time import sleep
from typing import Any

from google import genai
from google.genai import errors
from google.genai import types

from .config import Settings
from .schemas import AskResponse, GroundedAnswer, Source
from .vector_store import VectorStore


SYSTEM_INSTRUCTION = """You answer questions about a single supplied policy or contract using only the passages provided.
Answer ONLY using facts explicitly stated in those passages. Never use outside knowledge, never guess, and never extrapolate.
Carefully inspect every supplied passage before deciding. The question may paraphrase the document; answer when the passages state the requested fact, even if they use different wording or the fact appears within a longer passage. Do not decline merely because the wording differs.
If one or more passages contain the facts needed to answer the question, set found to true and answer clearly and concisely using only those facts. Cite each supported point with the exact full sentence or sentences copied verbatim from a supplied passage, with the page number shown in its [Page X] label.
Set found to false only when the supplied passages do not state the facts needed to answer the question. For an unsupported or out-of-scope question, including a request for a CEO's salary when no such fact appears in the passages, answer exactly "Not found in document" and return no citations. Never fill a gap with outside knowledge or assumptions.
Return only the JSON object matching the requested schema."""

RETRIEVAL_DECLINE_REASON = "No passage matched closely enough, so the app declines instead of guessing."
GENERATION_DECLINE_REASON = "The retrieved passages did not provide directly verifiable support."
GEMINI_RETRY_DELAYS_SECONDS = (2, 4, 8)
logger = logging.getLogger(__name__)


class RAGEngine:
    def __init__(self, store: VectorStore, settings: Settings) -> None:
        self.store = store
        self.settings = settings
        self.client = genai.Client(api_key=settings.gemini_api_key) if settings.gemini_api_key else None

    def ask(self, doc_id: str, question: str) -> AskResponse:
        started = perf_counter()
        try:
            retrieved = self.store.search(doc_id, question, self.settings.top_k)
        except KeyError:
            raise

        top_score = retrieved[0]["similarity"] if retrieved else 0.0
        if not retrieved or top_score < self.settings.similarity_threshold:
            return AskResponse(
                found=False,
                answer="Not found in document",
                reason=RETRIEVAL_DECLINE_REASON,
                sources=[],
                top_score=top_score,
                latency_ms=round((perf_counter() - started) * 1000),
            )

        if self.client is None:
            raise RuntimeError("GEMINI_API_KEY is not configured.")

        passages = "\n\n".join(
            f"[Page {item['page_number']}]\n{item['text']}" for item in retrieved
        )
        prompt = f"Question: {question}\n\nRetrieved passages:\n{passages}"
        response = self._generate_content_with_retry(prompt)
        generated = self._parse_response(response)

        if (
            not generated.found
            or not generated.answer.strip()
            or generated.answer.strip() == "Not found in document"
        ):
            return AskResponse(
                found=False,
                answer="Not found in document",
                reason=GENERATION_DECLINE_REASON,
                sources=[],
                top_score=top_score,
                latency_ms=round((perf_counter() - started) * 1000),
            )

        sources = self._validate_citations(generated, retrieved)
        if not sources:
            # A grounded answer without a verifiable verbatim citation is declined.
            logger.warning(
                "Declining Gemini's answer because none of its citations could be verified against retrieved text."
            )
            return AskResponse(
                found=False,
                answer="Not found in document",
                reason=GENERATION_DECLINE_REASON,
                sources=[],
                top_score=top_score,
                latency_ms=round((perf_counter() - started) * 1000),
            )

        return AskResponse(
            found=True,
            answer=generated.answer.strip(),
            reason=None,
            sources=sources,
            top_score=top_score,
            latency_ms=round((perf_counter() - started) * 1000),
        )

    def _generate_content_with_retry(self, prompt: str) -> Any:
        """Retry only transient Gemini availability and rate-limit errors."""
        if self.client is None:
            raise RuntimeError("GEMINI_API_KEY is not configured.")

        config = types.GenerateContentConfig(
            system_instruction=SYSTEM_INSTRUCTION,
            response_mime_type="application/json",
            response_schema=GroundedAnswer,
            temperature=0,
        )
        for attempt in range(len(GEMINI_RETRY_DELAYS_SECONDS) + 1):
            try:
                return self.client.models.generate_content(
                    model=self.settings.gemini_model,
                    contents=prompt,
                    config=config,
                )
            except errors.APIError as exc:
                transient = (
                    exc.code in {429, 503}
                    or (exc.status or "").upper() == "UNAVAILABLE"
                    or "UNAVAILABLE" in str(exc).upper()
                )
                if not transient or attempt >= len(GEMINI_RETRY_DELAYS_SECONDS):
                    raise

                delay_seconds = GEMINI_RETRY_DELAYS_SECONDS[attempt]
                logger.warning(
                    "Gemini returned a transient error (code=%s, status=%s); "
                    "retrying attempt %s/4 in %s seconds.",
                    exc.code,
                    exc.status,
                    attempt + 2,
                    delay_seconds,
                )
                sleep(delay_seconds)

        raise RuntimeError("Gemini generation ended without a response.")

    @staticmethod
    def _parse_response(response: Any) -> GroundedAnswer:
        parsed = getattr(response, "parsed", None)
        if isinstance(parsed, GroundedAnswer):
            return parsed
        if parsed is not None:
            return GroundedAnswer.model_validate(parsed)
        text = getattr(response, "text", None)
        if not text:
            raise ValueError("Gemini returned an empty response.")
        return GroundedAnswer.model_validate_json(text)

    @staticmethod
    def _validate_citations(generated: GroundedAnswer, retrieved: list[dict[str, Any]]) -> list[Source]:
        sources: list[Source] = []
        seen: set[tuple[int, str]] = set()
        for citation in generated.citations:
            quote = citation.quote
            if not quote or not quote.strip():
                continue
            verified_matches: list[tuple[dict[str, Any], str]] = []
            for item in retrieved:
                matched_quote = RAGEngine._match_verbatim_quote(quote, item["text"])
                if matched_quote:
                    verified_matches.append((item, matched_quote))
            if not verified_matches:
                logger.warning(
                    "Declining a generated citation because its quote was not found verbatim in retrieved text (page %s).",
                    citation.page_number,
                )
                continue

            match, exact_quote = next(
                (
                    pair
                    for pair in verified_matches
                    if pair[0]["page_number"] == citation.page_number
                ),
                verified_matches[0],
            )
            if match["page_number"] != citation.page_number:
                logger.warning(
                    "Correcting generated citation page %s to verified source page %s.",
                    citation.page_number,
                    match["page_number"],
                )
            identity = (match["page_number"], exact_quote)
            if identity in seen:
                continue
            seen.add(identity)
            sources.append(
                Source(
                    page_number=match["page_number"],
                    quote=exact_quote,
                    full_chunk=match["text"],
                    similarity=match["similarity"],
                )
            )
        return sources

    @staticmethod
    def _match_verbatim_quote(quote: str, text: str) -> str | None:
        """Match exact wording while tolerating PDF line-wrap whitespace."""
        words = quote.strip().split()
        if not words:
            return None
        pattern = r"\s+".join(re.escape(word) for word in words)
        match = re.search(pattern, text, flags=re.DOTALL)
        return match.group(0) if match else None
