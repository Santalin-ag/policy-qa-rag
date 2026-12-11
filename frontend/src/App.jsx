import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Check, X } from 'lucide-react';
import Header from './components/Header.jsx';
import DocumentSidebar from './components/DocumentSidebar.jsx';
import Workspace from './components/Workspace.jsx';
import EvaluationReport from './components/EvaluationReport.jsx';
import { api } from './lib/api.js';

const THEME_KEY = 'policy-qa-theme-v2';
const DOCUMENT_KEY = 'policy-qa-active-document';

function initialTheme() {
  const saved = localStorage.getItem(THEME_KEY);
  return ['executive', 'midnight', 'warm'].includes(saved) ? saved : 'warm';
}

export default function App() {
  const [theme, setTheme] = useState(initialTheme);
  const [activeView, setActiveView] = useState('workspace');
  const [backendStatus, setBackendStatus] = useState('checking');
  const [documents, setDocuments] = useState([]);
  const [documentsLoading, setDocumentsLoading] = useState(true);
  const [activeDocId, setActiveDocId] = useState(() => localStorage.getItem(DOCUMENT_KEY) || '');
  const [messagesByDoc, setMessagesByDoc] = useState({});
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadMessage, setUploadMessage] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [toast, setToast] = useState(null);
  const activeDocument = useMemo(() => documents.find((item) => item.doc_id === activeDocId) || null, [documents, activeDocId]);
  const messages = messagesByDoc[activeDocId] || [];

  const refreshDocuments = useCallback(async () => {
    setDocumentsLoading(true);
    try {
      const result = await api.documents();
      setDocuments(result);
      setActiveDocId((current) => {
        if (current && result.some((item) => item.doc_id === current)) return current;
        return result[0]?.doc_id || '';
      });
      return result;
    } finally {
      setDocumentsLoading(false);
    }
  }, []);

  const checkBackend = useCallback(async () => {
    try {
      const health = await api.health();
      setBackendStatus(health.status === 'ok' ? 'online' : 'checking');
    } catch {
      setBackendStatus('offline');
    }
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem(DOCUMENT_KEY, activeDocId);
  }, [activeDocId]);

  useEffect(() => {
    let alive = true;
    checkBackend();
    refreshDocuments().catch((error) => {
      if (alive) showToast(error.message, 'error');
    });
    const interval = window.setInterval(checkBackend, 20000);
    return () => { alive = false; window.clearInterval(interval); };
  }, [checkBackend, refreshDocuments]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    function handleEscape(event) { if (event.key === 'Escape') setDrawerOpen(false); }
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, []);

  function showToast(message, kind = 'success') {
    setToast({ message, kind, id: Date.now() });
  }

  async function handleUpload(file) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      showToast('Choose a PDF file to add it to your library.', 'error');
      return;
    }
    setUploading(true);
    setUploadMessage('Parsing pages & indexing locally…');
    try {
      const indexed = await api.upload(file);
      const list = await refreshDocuments();
      setActiveDocId(indexed.doc_id);
      setMessagesByDoc((current) => ({ ...current, [indexed.doc_id]: [] }));
      setDrawerOpen(false);
      showToast(`${indexed.filename} is indexed and ready.`, 'success');
      return list;
    } catch (error) {
      showToast(error.message, 'error');
    } finally {
      setUploading(false);
      setUploadMessage('');
    }
  }

  async function handleDelete(document) {
    if (!window.confirm(`Delete “${document.filename}” and its local index?`)) return;
    try {
      await api.removeDocument(document.doc_id);
      setDocuments((current) => current.filter((item) => item.doc_id !== document.doc_id));
      setMessagesByDoc((current) => {
        const next = { ...current };
        delete next[document.doc_id];
        return next;
      });
      setActiveDocId((current) => current === document.doc_id ? '' : current);
      showToast(`${document.filename} was removed.`, 'success');
    } catch (error) {
      showToast(error.message, 'error');
    }
  }

  async function submitQuestion(event, promptOverride) {
    event?.preventDefault?.();
    const prompt = (promptOverride ?? question).trim();
    if (!activeDocId || !prompt || asking) return;

    const userMessage = { id: `user-${Date.now()}`, role: 'user', content: prompt };
    setMessagesByDoc((current) => ({ ...current, [activeDocId]: [...(current[activeDocId] || []), userMessage] }));
    setQuestion('');
    setAsking(true);
    try {
      const result = await api.ask(activeDocId, prompt);
      setMessagesByDoc((current) => ({
        ...current,
        [activeDocId]: [...(current[activeDocId] || []), { id: `assistant-${Date.now()}`, role: 'assistant', result }],
      }));
    } catch (error) {
      setMessagesByDoc((current) => ({
        ...current,
        [activeDocId]: [...(current[activeDocId] || []), { id: `assistant-${Date.now()}`, role: 'assistant', error: error.message }],
      }));
    } finally {
      setAsking(false);
    }
  }

  return (
    <div className="app-shell">
      <Header
        activeView={activeView}
        onViewChange={setActiveView}
        backendStatus={backendStatus}
        theme={theme}
        onThemeChange={setTheme}
        onToggleDrawer={() => setDrawerOpen(true)}
      />

      {activeView === 'workspace' ? (
        <main className="workspace-layout page-frame">
          <DocumentSidebar
            documents={documents}
            activeDocId={activeDocId}
            onSelect={setActiveDocId}
            onUpload={handleUpload}
            onDelete={handleDelete}
            uploading={uploading}
            uploadMessage={uploadMessage}
            loadingDocuments={documentsLoading}
            isOpen={drawerOpen}
            onClose={() => setDrawerOpen(false)}
          />
          <Workspace
            document={activeDocument}
            messages={messages}
            question={question}
            onQuestionChange={setQuestion}
            onSubmit={submitQuestion}
            onSuggestion={(prompt) => submitQuestion(null, prompt)}
            loading={asking}
            onUploadClick={() => setDrawerOpen(true)}
          />
        </main>
      ) : <EvaluationReport />}

      <footer className="app-footer page-frame">
        <span><span className="footer-brand-mark">P</span> Policy &amp; Contract Q&amp;A</span>
        <span>Evidence first. Answers with context.</span>
        <span className="footer-local"><span /> Running locally</span>
      </footer>

      {toast && (
        <div className={`toast toast-${toast.kind}`} role="status">
          {toast.kind === 'error' ? <AlertCircle size={16} /> : <Check size={16} />}
          <span>{toast.message}</span>
          <button className="icon-button" onClick={() => setToast(null)} aria-label="Dismiss notification"><X size={15} /></button>
        </div>
      )}
    </div>
  );
}
