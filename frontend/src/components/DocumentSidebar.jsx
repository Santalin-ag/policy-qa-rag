import { useRef, useState } from 'react';
import {
  Check,
  FileText,
  FileUp,
  LoaderCircle,
  MoreHorizontal,
  Plus,
  ShieldCheck,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';

function formatDate(value) {
  if (!value) return 'Recently added';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Recently added';
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(date);
}

export default function DocumentSidebar({
  documents,
  activeDocId,
  onSelect,
  onUpload,
  onDelete,
  uploading,
  uploadMessage,
  loadingDocuments,
  onClose,
  isOpen,
}) {
  const inputRef = useRef(null);
  const [dragActive, setDragActive] = useState(false);

  function pickFile(file) {
    if (file) onUpload(file);
  }

  function handleDrop(event) {
    event.preventDefault();
    setDragActive(false);
    pickFile(event.dataTransfer.files?.[0]);
  }

  return (
    <>
      <button className={`drawer-scrim ${isOpen ? 'is-visible' : ''}`} aria-label="Close documents drawer" onClick={onClose} />
      <aside className={`documents-sidebar ${isOpen ? 'drawer-open' : ''}`} aria-label="Documents">
        <div className="sidebar-heading-row">
          <div>
            <div className="eyebrow">Knowledge library</div>
            <h2>Documents <span className="count-pill">{documents.length}</span></h2>
          </div>
          <button className="icon-button drawer-close-button" aria-label="Close documents" onClick={onClose}><X size={18} /></button>
        </div>

        <div
          className={`upload-zone ${dragActive ? 'drag-active' : ''} ${uploading ? 'is-uploading' : ''}`}
          onDragEnter={(event) => { event.preventDefault(); setDragActive(true); }}
          onDragOver={(event) => event.preventDefault()}
          onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setDragActive(false); }}
          onDrop={handleDrop}
        >
          <input
            ref={inputRef}
            className="visually-hidden"
            type="file"
            accept="application/pdf,.pdf"
            onChange={(event) => { pickFile(event.target.files?.[0]); event.target.value = ''; }}
          />
          <div className="upload-icon-wrap">
            {uploading ? <LoaderCircle className="spin" size={21} /> : dragActive ? <FileUp size={21} /> : <UploadCloud size={21} />}
          </div>
          <div className="upload-copy">
            <strong>{uploading ? 'Indexing your document' : dragActive ? 'Drop to upload' : 'Add a document'}</strong>
            <span>{uploading ? uploadMessage || 'Parsing pages & indexing locally…' : 'Drag a PDF here or choose a file'}</span>
          </div>
          <button className="upload-button flex items-center justify-center gap-2" onClick={() => inputRef.current?.click()} disabled={uploading}>
            {uploading ? <LoaderCircle className="spin" size={15} /> : <Plus size={15} />}
            {uploading ? 'Working…' : 'Upload PDF'}
          </button>
          <div className="upload-footnote"><ShieldCheck size={13} /> Pages split into ~500-token chunks and indexed locally with FAISS.</div>
        </div>

        <div className="library-list-heading">
          <span>YOUR LIBRARY</span>
          <button className="icon-button quiet-icon-button" title="Documents are refreshed automatically" aria-label="Library options"><MoreHorizontal size={18} /></button>
        </div>

        <div className="document-list">
          {loadingDocuments && documents.length === 0 ? (
            <div className="document-skeleton-list" aria-label="Loading documents" aria-live="polite">
              {[0, 1, 2].map((item) => (
                <div className="document-skeleton" key={item} aria-hidden="true">
                  <span className="skeleton-block skeleton-file" />
                  <span className="skeleton-copy"><i className="skeleton-block skeleton-title" /><i className="skeleton-block skeleton-subtitle" /></span>
                </div>
              ))}
            </div>
          ) : documents.length === 0 ? (
            <div className="sidebar-empty">
              <div className="sidebar-empty-icon"><FileText size={18} /></div>
              <strong>Your library is empty</strong>
              <span>Upload a policy or contract to begin.</span>
            </div>
          ) : documents.map((document) => {
            const selected = document.doc_id === activeDocId;
            return (
              <div className={`document-card ${selected ? 'is-selected' : ''}`} key={document.doc_id}>
                <button
                  type="button"
                  className="document-card-select"
                  onClick={() => { onSelect(document.doc_id); onClose(); }}
                  aria-pressed={selected}
                >
                  <div className="document-card-top">
                    <div className={`document-file-icon ${selected ? 'is-selected' : ''}`}><FileText size={18} /></div>
                    <div className="document-card-title-wrap">
                      <strong title={document.filename}>{document.filename}</strong>
                      <span>{formatDate(document.uploaded_at)}</span>
                    </div>
                    <span className="document-ready-mark" title="Indexed and ready"><Check size={12} /></span>
                  </div>
                  <div className="document-card-bottom">
                    <span className="indexed-status"><span className="mini-status-dot" /> Indexed and ready</span>
                    <span className="doc-metadata">{document.page_count} pages <i /> {document.chunk_count} chunks</span>
                  </div>
                </button>
                <button
                  type="button"
                  className="document-delete icon-button"
                  title={`Delete ${document.filename}`}
                  aria-label={`Delete ${document.filename}`}
                  onClick={() => onDelete(document)}
                ><Trash2 size={15} /></button>
              </div>
            );
          })}
        </div>

        <div className="sidebar-bottom-note">
          <div className="sidebar-bottom-icon"><ShieldCheck size={15} /></div>
          <div><strong>Private by design</strong><span>Documents stay in your local workspace.</span></div>
        </div>
      </aside>
    </>
  );
}
