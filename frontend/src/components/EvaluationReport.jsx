import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  BadgeCheck,
  Clock3,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  FileText,
  Gauge,
  LoaderCircle,
  RotateCw,
  ShieldCheck,
  Target,
} from 'lucide-react';
import { api } from '../lib/api.js';

const EMPTY_TEXT = 'Run the 15-question evaluation suite to populate live hallucination metrics here';

function firstValue(sources, keys) {
  for (const source of sources) {
    if (!source || typeof source !== 'object') continue;
    for (const key of keys) if (source[key] !== undefined && source[key] !== null) return source[key];
  }
  return undefined;
}

function asPercent(value) {
  if (value === undefined || value === null || value === '') return null;
  const number = Number(value);
  if (!Number.isFinite(number)) return null;
  return `${Math.round(number <= 1 ? number * 100 : number)}%`;
}

function getRows(payload) {
  if (Array.isArray(payload)) return payload;
  const candidates = [payload?.questions, payload?.results, payload?.cases, payload?.items, payload?.evaluation_results];
  return candidates.find(Array.isArray) || [];
}

function normalizeRow(row, index) {
  const question = firstValue([row], ['question', 'prompt', 'query', 'input']) || `Question ${index + 1}`;
  const doc = firstValue([row], ['document', 'document_name', 'filename', 'doc_name', 'doc_id']) || '—';
  const typeValue = String(firstValue([row], ['type', 'question_type', 'expected_type', 'category']) || '').toLowerCase();
  const isAnswerable = typeValue.includes('answer') && !typeValue.includes('unanswer')
    ? true
    : typeValue.includes('unanswer') || typeValue.includes('out') || typeValue.includes('guardrail')
      ? false
      : Boolean(row.expected_found ?? row.answerable ?? row.expected_answerable ?? true);
  const foundValue = firstValue([row], ['found', 'system_found', 'answered', 'answer_found']);
  const decision = String(firstValue([row], ['system_decision', 'decision', 'status']) || '').toLowerCase();
  const answered = foundValue !== undefined
    ? Boolean(foundValue)
    : decision.includes('not found') || decision.includes('declin')
      ? false
      : decision.includes('answer')
        ? true
        : Boolean(row.answer && !String(row.answer).toLowerCase().includes('not found in document'));
  const passValue = firstValue([row], ['passed', 'pass', 'is_pass', 'success', 'correct']);
  const passed = passValue !== undefined ? Boolean(passValue) : (isAnswerable ? answered : !answered);
  const score = firstValue([row], ['top_score', 'top_similarity', 'similarity', 'score']);
  const rawSources = firstValue([row], ['sources', 'citations', 'source_preview']);

  return {
    id: row.id ?? row.question_id ?? index,
    question: String(question),
    document: String(doc),
    isAnswerable,
    answered,
    passed,
    score: score !== undefined && score !== null && Number.isFinite(Number(score)) ? Number(score) : null,
    latency: Number.isFinite(Number(row.latency_ms)) ? Number(row.latency_ms) : null,
    answer: String(row.answer || row.response || ''),
    sources: Array.isArray(rawSources) ? rawSources : [],
  };
}

function KpiCard({ label, value, detail, icon: Icon, tone }) {
  return (
    <article className="kpi-card">
      <div className={`kpi-icon kpi-${tone}`}><Icon size={18} /></div>
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      <div className="kpi-detail">{detail}</div>
    </article>
  );
}

function EmptyState({ onRetry, loading }) {
  return (
    <div className="evaluation-empty-state">
      <svg className="evaluation-empty-illustration" viewBox="0 0 140 112" aria-hidden="true">
        <rect x="24" y="18" width="62" height="76" rx="5" className="illustration-page-back" />
        <rect x="53" y="10" width="64" height="80" rx="5" className="illustration-page-front" />
        <path d="M66 30h38M66 41h38M66 52h28M36 67h36M36 77h27" className="illustration-lines" />
        <circle cx="105" cy="82" r="17" className="illustration-seal" />
        <path d="m98 82 5 5 10-11" className="illustration-check" />
      </svg>
      <span className="eyebrow">EVALUATION WORKSPACE</span>
      <h2>No evaluation data yet</h2>
      <p>{EMPTY_TEXT}</p>
      <button className="secondary-button" onClick={onRetry} disabled={loading}>
        {loading ? <LoaderCircle className="spin" size={15} /> : <RotateCw size={15} />}
        Refresh report
      </button>
      <div className="evaluation-empty-foot"><CircleHelp size={14} /> Metrics appear here after a completed evaluation run.</div>
    </div>
  );
}

function EvaluationSkeleton() {
  return (
    <main className="evaluation-page evaluation-page-loading" aria-label="Loading evaluation report">
      <div className="skeleton-block report-skeleton-kicker" />
      <div className="skeleton-block report-skeleton-title" />
      <div className="skeleton-block report-skeleton-copy" />
      <div className="report-skeleton-kpis">
        {[0, 1, 2, 3].map((item) => <div className="skeleton-block report-skeleton-kpi" key={item} />)}
      </div>
      <div className="skeleton-block report-skeleton-chart" />
      <div className="skeleton-block report-skeleton-table" />
    </main>
  );
}

function SimilarityThresholdChart({ rows, threshold }) {
  const scoredRows = rows.filter((row) => row.score !== null);
  if (!scoredRows.length) return null;

  const width = 920;
  const height = 205;
  const left = 42;
  const right = 14;
  const top = 14;
  const bottom = 34;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const yFor = (score) => top + (1 - Math.max(0, Math.min(1, score))) * plotHeight;
  const xFor = (index) => left + ((index + 0.5) / scoredRows.length) * plotWidth;
  const aboveGate = scoredRows.filter((row) => row.score >= threshold).length;
  const thresholdPercent = Math.round(threshold * 100);

  return (
    <section className="similarity-panel" aria-labelledby="similarity-title">
      <div className="similarity-panel-heading">
        <div>
          <span className="eyebrow">RETRIEVAL QUALITY</span>
          <h2 id="similarity-title">Similarity vs. retrieval threshold</h2>
          <p>Each point is a question’s highest cosine similarity score.</p>
        </div>
        <div className="similarity-summary"><strong>{aboveGate}/{scoredRows.length}</strong><span>above the {thresholdPercent}% gate</span></div>
      </div>
      <div className="similarity-chart-wrap">
        <svg className="similarity-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Question similarity scores compared with the ${thresholdPercent} percent retrieval threshold`}>
          {[0, 0.25, 0.5, 0.75, 1].map((tick) => (
            <g key={tick}>
              <line x1={left} x2={width - right} y1={yFor(tick)} y2={yFor(tick)} className="chart-gridline" />
              <text x={left - 10} y={yFor(tick) + 3} textAnchor="end" className="chart-axis-label">{Math.round(tick * 100)}</text>
            </g>
          ))}
          <line x1={left} x2={width - right} y1={yFor(threshold)} y2={yFor(threshold)} className="chart-threshold-line" />
          <text x={width - right} y={yFor(threshold) - 6} textAnchor="end" className="chart-threshold-label">RETRIEVAL GATE · {thresholdPercent}%</text>
          {scoredRows.map((row, index) => (
            <g key={row.id}>
              <title>{`${row.id}: ${Math.round(row.score * 100)}% similarity · ${row.question}`}</title>
              <circle cx={xFor(index)} cy={yFor(row.score)} r="5.5" className={`chart-point ${row.score >= threshold ? 'chart-point-above' : 'chart-point-below'}`} />
              <text x={xFor(index)} y={height - 11} textAnchor="middle" className="chart-question-label">{row.id}</text>
            </g>
          ))}
        </svg>
      </div>
      <div className="similarity-chart-legend"><span><i className="legend-dot legend-above" />At or above threshold</span><span><i className="legend-dot legend-below" />Below threshold</span><span className="similarity-no-score">{rows.length - scoredRows.length} without a score</span></div>
    </section>
  );
}

export default function EvaluationReport() {
  const [state, setState] = useState({ loading: true, payload: null, error: null, empty: false });
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [expandedRow, setExpandedRow] = useState(null);

  async function loadReport() {
    setState((current) => ({ ...current, loading: true, error: null }));
    try {
      const payload = await api.evaluation();
      const rows = getRows(payload);
      const hasMetrics = payload && typeof payload === 'object' && Object.keys(payload).some((key) => ['metrics', 'summary', 'total_questions'].includes(key));
      setState({ loading: false, payload, error: null, empty: (!Array.isArray(payload) || payload.length === 0) && rows.length === 0 && !hasMetrics });
    } catch (error) {
      if (error.status === 404) setState({ loading: false, payload: null, error: null, empty: true });
      else setState({ loading: false, payload: null, error: error.message, empty: false });
    }
  }

  useEffect(() => { loadReport(); }, []);

  const payload = state.payload;
  const metrics = payload?.metrics || payload?.summary || payload || {};
  const rows = useMemo(() => getRows(payload).map(normalizeRow), [payload]);
  const answerable = rows.filter((row) => row.isAnswerable);
  const outOfScope = rows.filter((row) => !row.isAnswerable);
  const declinedOutOfScope = outOfScope.filter((row) => !row.answered).length;
  const failedAnswerable = answerable.filter((row) => !row.passed).length;

  const total = firstValue([metrics, payload], ['total_questions', 'totalQuestions', 'total', 'question_count']) ?? rows.length;
  const hallucination = asPercent(firstValue([metrics, payload], ['hallucination_rate', 'hallucinationRate', 'hallucination_rate_pct']))
    || asPercent(outOfScope.length ? (outOfScope.length - declinedOutOfScope) / outOfScope.length : 0);
  const declinedMetric = firstValue([metrics, payload], ['out_of_scope_declined', 'out_of_scope_declined_count', 'declined_out_of_scope']);
  const declinedDisplay = typeof declinedMetric === 'string' && declinedMetric.includes('/')
    ? declinedMetric
    : `${declinedMetric ?? declinedOutOfScope} / ${firstValue([metrics, payload], ['out_of_scope_total', 'unanswerable_total', 'unanswerable_questions']) ?? outOfScope.length}`;
  const accuracy = asPercent(firstValue([metrics, payload], ['answerable_accuracy', 'answerable_accuracy_pct', 'accuracy', 'accuracy_rate']))
    || asPercent(answerable.length ? (answerable.length - failedAnswerable) / answerable.length : 0);
  const answerablePassed = firstValue([metrics, payload], ['answerable_passed']) ?? answerable.filter((row) => row.passed).length;
  const answerableTotal = firstValue([metrics, payload], ['answerable_total']) ?? answerable.length;
  const avgLatency = firstValue([metrics, payload], ['avg_latency_ms', 'average_latency_ms'])
    ?? Math.round(rows.reduce((sum, row) => sum + (row.latency || 0), 0) / (rows.length || 1));
  const threshold = Number(firstValue([metrics, payload], ['similarity_threshold']) ?? 0.32);

  const filteredRows = rows.filter((row) => {
    const matchesSearch = `${row.question} ${row.document}`.toLowerCase().includes(search.toLowerCase());
    const matchesType = typeFilter === 'all' || (typeFilter === 'answerable' ? row.isAnswerable : !row.isAnswerable);
    return matchesSearch && matchesType;
  });

  if (state.loading) return <EvaluationSkeleton />;
  if (state.empty) return <main className="evaluation-page"><EmptyState onRetry={loadReport} loading={state.loading} /></main>;
  if (state.error) {
    return (
      <main className="evaluation-page">
        <div className="evaluation-error-state"><div className="error-icon"><AlertTriangle size={21} /></div><h2>Report unavailable</h2><p>{state.error}</p><button className="secondary-button" onClick={loadReport}><RotateCw size={15} /> Try again</button></div>
      </main>
    );
  }

  return (
    <main className="evaluation-page">
      <div className="evaluation-heading-row">
        <div><span className="eyebrow">QUALITY &amp; RELIABILITY</span><h1>Evaluation report</h1><p>Measure groundedness and answer quality across your question suite.</p></div>
        <div className="evaluation-heading-actions"><span className="report-question-count">{total} question benchmark</span><button className="secondary-button report-refresh" onClick={loadReport} disabled={state.loading}><RotateCw size={15} /> Refresh report</button></div>
      </div>

      <section className="kpi-grid" aria-label="Evaluation metrics">
        <KpiCard label="Answerable accuracy" value={`${answerablePassed}/${answerableTotal}`} detail={`${accuracy} · correct evidence-backed answers`} icon={Target} tone="indigo" />
        <KpiCard label="Out-of-scope declined" value={declinedDisplay} detail="Unsupported questions declined" icon={ShieldCheck} tone="green" />
        <KpiCard label="Hallucination rate" value={hallucination} detail="Out-of-scope answers returned" icon={AlertTriangle} tone="amber" />
        <KpiCard label="Average latency" value={`${(Number(avgLatency) / 1000).toFixed(1)}s`} detail={`${Number(avgLatency).toLocaleString()} ms across the suite`} icon={Clock3} tone="rose" />
      </section>

      <SimilarityThresholdChart rows={rows} threshold={threshold} />

      <section className="results-panel">
        <div className="results-panel-header">
          <div><h2>Question-level results</h2><p>Inspect each decision, score, and supporting evidence.</p></div>
          <div className="results-controls">
            <label className="table-search"><span className="visually-hidden">Filter questions</span><SearchGlyph /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Filter questions…" /></label>
            <select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)} aria-label="Filter by question type">
              <option value="all">All types</option><option value="answerable">Answerable</option><option value="unanswerable">Unanswerable</option>
            </select>
          </div>
        </div>
        {filteredRows.length === 0 ? (
          <div className="table-empty"><FileText size={18} /><span>No questions match this filter.</span></div>
        ) : (
          <div className="results-table-wrap">
            <table className="results-table">
              <thead><tr><th>Question</th><th>Document</th><th>Type</th><th>System decision</th><th>Top similarity</th><th>Result</th><th><span className="visually-hidden">Details</span></th></tr></thead>
              <tbody>
                {filteredRows.map((row) => (
                  <ResultRow key={row.id} row={row} expanded={expandedRow === row.id} onToggle={() => setExpandedRow((current) => current === row.id ? null : row.id)} />
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="results-panel-footer"><span>Showing <b>{filteredRows.length}</b> of <b>{rows.length}</b> questions</span><span><ArrowDownToLine size={13} /> Live from evaluation endpoint</span></div>
      </section>
    </main>
  );
}

function SearchGlyph() {
  return <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>;
}

function ResultRow({ row, expanded, onToggle }) {
  const typeLabel = row.isAnswerable ? 'Answerable' : 'Unanswerable';
  const score = row.score === null ? '—' : `${Math.round(row.score <= 1 ? row.score * 100 : row.score)}%`;
  return (
    <>
      <tr className={`result-row ${expanded ? 'is-expanded' : ''}`}>
        <td><button className="question-cell-button" onClick={onToggle}>{row.question}</button></td>
        <td><span className="table-document"><FileText size={14} />{row.document}</span></td>
        <td><span className={`type-badge ${row.isAnswerable ? 'type-answerable' : 'type-unanswerable'}`}>{typeLabel}</span></td>
        <td><span className={`decision-value ${row.answered ? 'decision-answered' : 'decision-declined'}`}><span />{row.answered ? 'Answered' : 'Not Found'}</span></td>
        <td><span className="score-value"><Gauge size={14} />{score}</span></td>
        <td><span className={`pass-badge ${row.passed ? 'pass' : 'fail'}`}>{row.passed ? <BadgeCheck size={13} /> : <AlertTriangle size={13} />}{row.passed ? 'Pass' : 'Fail'}</span></td>
        <td><button className="row-expand-button" onClick={onToggle} aria-label={expanded ? 'Collapse result' : 'Expand result'}>{expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</button></td>
      </tr>
      {expanded && (
        <tr className="result-detail-row"><td colSpan="7">
          <div className="result-detail-grid">
            <div><div className="detail-label">SYSTEM ANSWER</div><p>{row.answer || 'No answer text was included in the evaluation payload.'}</p></div>
            <div><div className="detail-label">SOURCE PREVIEW</div>{row.sources.length ? row.sources.map((source, index) => <div className="evaluation-source" key={index}><blockquote>“{source.quote || source.text || source.full_chunk || 'Source passage'}” <small>Page {source.page_number ?? '—'}</small></blockquote>{source.full_chunk && <details><summary>Inspect retrieved chunk</summary><p>{source.full_chunk}</p></details>}</div>) : <p className="muted-detail">No source preview returned.</p>}</div>
          </div>
        </td></tr>
      )}
    </>
  );
}
