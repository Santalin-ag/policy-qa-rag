import { useState } from 'react';
import { BadgeCheck, ChevronDown, ChevronUp, Clock3, FileSearch, Quote, ShieldAlert } from 'lucide-react';

function formatLatency(value) {
  const seconds = (Number(value) || 0) / 1000;
  return `${seconds.toFixed(1)}s`;
}

export default function AnswerCard({ result, error }) {
  const [sourcesOpen, setSourcesOpen] = useState(true);
  const [expandedSources, setExpandedSources] = useState({});

  if (error) {
    return (
      <article className="answer-card answer-error">
        <div className="answer-status status-error"><ShieldAlert size={15} /> Unable to answer</div>
        <p className="answer-explanation">{error}</p>
      </article>
    );
  }

  const found = Boolean(result?.found);
  const sources = result?.sources || [];

  return (
    <article className={`answer-card ${found ? 'answer-grounded' : 'answer-declined'}`}>
      <div className="answer-card-heading">
        <div className={`answer-status ${found ? 'status-grounded' : 'status-declined'}`}>
          {found ? <BadgeCheck size={15} /> : <ShieldAlert size={15} />}
          {found ? 'Grounded in Document' : 'Not found in document'}
        </div>
        {found && <span className="latency-pill"><Clock3 size={13} /> {formatLatency(result.latency_ms)}</span>}
      </div>

      {found ? (
        <>
          <p className="answer-copy">{result.answer}</p>
          <div className="source-panel">
            <button className="source-panel-toggle" aria-expanded={sourcesOpen} onClick={() => setSourcesOpen((open) => !open)}>
              <span className="source-panel-label"><FileSearch size={15} /> Sources <span className="source-count">{sources.length}</span></span>
              {sourcesOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>
            {sourcesOpen && (
              <div className="source-list">
                {sources.map((source, index) => {
                  const expanded = Boolean(expandedSources[index]);
                  const similarity = Math.max(0, Math.min(100, Math.round((Number(source.similarity) || 0) * 100)));
                  return (
                    <div className="source-card" key={`${source.page_number}-${index}`}>
                      <div className="source-card-head">
                        <span className="source-page"><span className="source-index">{String(index + 1).padStart(2, '0')}</span> Source · Page {source.page_number}</span>
                        <span className="confidence-pill">{similarity}% match</span>
                      </div>
                      <div className="quote-callout"><Quote size={14} /><p>{source.quote}</p></div>
                      <button
                        className="chunk-toggle"
                        aria-expanded={expanded}
                        onClick={() => setExpandedSources((current) => ({ ...current, [index]: !current[index] }))}
                      >
                        {expanded ? 'Hide full chunk' : 'Show full chunk'}
                        {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                      </button>
                      {expanded && <div className="full-chunk">{source.full_chunk}</div>}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      ) : (
        <>
          <p className="declined-title">Not found in document</p>
          <p className="answer-explanation">{result?.reason || 'No passage matched closely enough, so the app declines instead of guessing.'}</p>
          <div className="no-source-box"><FileSearch size={15} /> No source passage retrieved</div>
        </>
      )}
    </article>
  );
}
