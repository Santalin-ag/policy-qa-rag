import { useEffect, useRef } from 'react';
import {
  ArrowUp,
  BadgeCheck,
  FileText,
  FileSearch,
  Lightbulb,
  LockKeyhole,
  MessageSquareText,
  ShieldAlert,
} from 'lucide-react';
import AnswerCard from './AnswerCard.jsx';

const suggestions = [
  { label: 'Summarize key obligations', icon: Lightbulb },
  { label: 'What are the termination terms?', icon: MessageSquareText },
  { label: "What is the CEO's salary?", icon: ShieldAlert, guardrail: true },
];

export default function Workspace({
  document,
  messages,
  question,
  onQuestionChange,
  onSubmit,
  onSuggestion,
  loading,
  onUploadClick,
}) {
  const scrollRef = useRef(null);
  const selectedName = document?.filename || '';

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, loading]);

  function handleKeyDown(event) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      onSubmit(event);
    }
  }

  return (
    <section className={`workspace-card ${document ? 'has-document' : 'no-document'}`} aria-label="Ask about your documents">
      {document ? (
        <>
          <div className="active-document-bar">
            <div className="active-document-file"><FileText size={17} /></div>
            <div className="active-document-copy">
              <span className="eyebrow">CURRENT DOCUMENT</span>
              <strong title={selectedName}>{selectedName}</strong>
            </div>
            <div className="grounded-mode-pill"><LockKeyhole size={13} /><span>Grounded Mode: <b>Strict</b></span></div>
          </div>

          <div className="conversation-scroll" ref={scrollRef}>
            {messages.length === 0 ? (
              <div className="conversation-welcome">
                <div className="welcome-orbit"><div className="welcome-center"><FileSearch size={22} /></div></div>
                <span className="eyebrow welcome-eyebrow">DOCUMENT READY</span>
                <h2>What would you like to know?</h2>
                <p>Ask a question about <strong>{selectedName}</strong>. Every answer is checked against the document and linked to its source.</p>
                <div className="welcome-trust-row"><BadgeCheck size={15} /> Verbatim citations <span /> Local retrieval <span /> No guessing</div>
              </div>
            ) : (
              <div className="conversation-thread">
                {messages.map((message) => (
                  <div className={`conversation-turn turn-${message.role}`} key={message.id}>
                    {message.role === 'user' ? (
                      <>
                        <div className="question-bubble">{message.content}</div>
                        <div className="user-avatar">You</div>
                      </>
                    ) : (
                      <>
                        <div className="assistant-avatar"><FileSearch size={15} /></div>
                        <div className="assistant-message">
                          <div className="assistant-label">Policy Assistant <span className="assistant-label-dot" /></div>
                          <AnswerCard result={message.result} error={message.error} />
                        </div>
                      </>
                    )}
                  </div>
                ))}
                {loading && (
                  <div className="conversation-turn turn-assistant retrieving-turn">
                    <div className="assistant-avatar"><FileSearch size={15} /></div>
                    <div className="retrieving-card">
                      <div className="retrieving-label">Searching your document</div>
                      <div className="retrieving-steps"><span /><span /><span /> <em>Checking passages and citations…</em></div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="composer-area">
            <div className="suggestion-row" aria-label="Suggested questions">
              <span className="suggestion-label">TRY ASKING</span>
              {suggestions.map(({ label, icon: Icon, guardrail }) => (
                <button
                  key={label}
                  className={`suggestion-chip ${guardrail ? 'guardrail-chip' : ''}`}
                  onClick={() => onSuggestion(label)}
                  disabled={loading}
                  title={guardrail ? 'Out-of-scope guardrail demonstration' : undefined}
                >
                  <Icon size={13} /> {label}
                </button>
              ))}
            </div>
            <form className="question-composer" onSubmit={onSubmit}>
              <textarea
                rows="1"
                value={question}
                onChange={(event) => onQuestionChange(event.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Ask about this document…"
                aria-label="Ask about this document"
                disabled={loading}
              />
              <div className="composer-meta"><span>Answers are grounded in the selected document</span><span>↵ to send · ⇧↵ for new line</span></div>
              <button className="send-button" type="submit" disabled={loading || !question.trim()} aria-label="Ask question">
                {loading ? <span className="button-spinner" /> : <ArrowUp size={18} />}
                <span>{loading ? 'Searching' : 'Ask'}</span>
              </button>
            </form>
            <div className="composer-privacy"><LockKeyhole size={12} /> Your question is processed against this document only.</div>
          </div>
        </>
      ) : (
        <div className="onboarding-state">
          <div className="onboarding-art">
            <svg viewBox="0 0 160 126" role="img" aria-label="A policy document with verified page citations">
              <rect x="30" y="19" width="67" height="88" rx="5" className="illustration-page-back" />
              <rect x="61" y="11" width="68" height="91" rx="5" className="illustration-page-front" />
              <path d="M73 32h37M73 43h37M73 54h25M42 82h39M42 91h26" className="illustration-lines" />
              <circle cx="116" cy="87" r="18" className="illustration-seal" />
              <path d="m108 87 5 5 10-11" className="illustration-check" />
              <path d="M117 11V24h12" className="illustration-fold" />
            </svg>
          </div>
          <span className="eyebrow">YOUR LEGAL KNOWLEDGE DESK</span>
          <h2>Clarity starts with a document.</h2>
          <p>Upload a policy or contract to ask precise questions and get answers anchored to the original text.</p>
          <button className="primary-button onboarding-button inline-flex items-center justify-center gap-2" onClick={onUploadClick}><FileText size={16} /> Upload your first PDF</button>
          <div className="onboarding-features">
            <div><span className="feature-icon feature-indigo"><FileSearch size={15} /></span><strong>Local embeddings</strong><small>Search stays in your workspace</small></div>
            <div><span className="feature-icon feature-green"><BadgeCheck size={15} /></span><strong>Page citations</strong><small>Trace every grounded answer</small></div>
            <div><span className="feature-icon feature-amber"><ShieldAlert size={15} /></span><strong>Honest boundaries</strong><small>Declines when evidence is missing</small></div>
          </div>
        </div>
      )}
    </section>
  );
}
