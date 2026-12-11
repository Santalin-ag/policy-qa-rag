import { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Check,
  BookOpenText,
  ChevronDown,
  FileQuestion,
  Menu,
  Moon,
  Palette,
  Scale,
  Sun,
} from 'lucide-react';

const themes = [
  { id: 'warm', label: 'Warm Editorial', detail: 'Parchment · Forest', swatch: 'theme-swatch-warm' },
  { id: 'executive', label: 'Executive Light', detail: 'Alabaster · Indigo', swatch: 'theme-swatch-light' },
  { id: 'midnight', label: 'Midnight Dark', detail: 'Obsidian · Emerald', swatch: 'theme-swatch-dark' },
];

export default function Header({
  activeView,
  onViewChange,
  backendStatus,
  theme,
  onThemeChange,
  onToggleDrawer,
}) {
  const [themeOpen, setThemeOpen] = useState(false);
  const menuRef = useRef(null);
  const activeTheme = themes.find((item) => item.id === theme) || themes[0];

  useEffect(() => {
    function handleOutsideClick(event) {
      if (menuRef.current && !menuRef.current.contains(event.target)) setThemeOpen(false);
    }
    function handleEscape(event) {
      if (event.key === 'Escape') setThemeOpen(false);
    }
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  const statusLabel = backendStatus === 'online'
    ? 'Backend connected'
    : backendStatus === 'checking'
      ? 'Connecting to backend'
      : 'Backend unavailable';

  return (
    <header className="topbar">
      <div className="topbar-main page-frame">
        <div className="brand-lockup">
          <button className="icon-button mobile-menu-button" aria-label="Open documents" onClick={onToggleDrawer}>
            <Menu size={19} />
          </button>
          <div className="brand-mark grid place-items-center"><Scale size={20} strokeWidth={1.9} /></div>
          <div className="brand-copy">
            <div className="brand-name">Policy &amp; Contract Q&amp;A</div>
            <div className="brand-subtitle">Local Embeddings <span>·</span> Citation-Grounded RAG</div>
          </div>
        </div>

        <div className="topbar-actions">
          <div className={`connection-status connection-${backendStatus}`} title={statusLabel}>
            <span className="connection-dot" />
            <span className="connection-label">{statusLabel}</span>
          </div>
          <div className="theme-switcher" ref={menuRef}>
            <button
              className={`theme-trigger ${themeOpen ? 'is-open' : ''}`}
              aria-haspopup="menu"
              aria-expanded={themeOpen}
              onClick={() => setThemeOpen((open) => !open)}
            >
              <Palette size={16} />
              <span className="theme-trigger-label">{activeTheme.label}</span>
              <ChevronDown size={14} className="theme-chevron" />
            </button>
            {themeOpen && (
              <div className="theme-menu" role="menu" aria-label="Choose appearance">
                <div className="theme-menu-heading">Appearance</div>
                {themes.map((item) => {
                  const ThemeIcon = item.id === 'midnight' ? Moon : item.id === 'warm' ? BookOpenText : Sun;
                  return (
                    <button
                      key={item.id}
                      className={`theme-option ${theme === item.id ? 'is-selected' : ''}`}
                      role="menuitemradio"
                      aria-checked={theme === item.id}
                      onClick={() => { onThemeChange(item.id); setThemeOpen(false); }}
                    >
                      <span className={`theme-swatch ${item.swatch}`} />
                      <span className="theme-option-copy">
                        <span>{item.label}</span>
                        <small>{item.detail}</small>
                      </span>
                      {theme === item.id ? <Check size={15} className="theme-check" /> : <ThemeIcon size={14} className="theme-option-icon" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="nav-row page-frame">
        <nav className="primary-nav" aria-label="Primary navigation">
          <button className={`nav-tab ${activeView === 'workspace' ? 'is-active' : ''}`} onClick={() => onViewChange('workspace')}>
            <FileQuestion size={16} />
            <span>Q&amp;A Workspace</span>
          </button>
          <button className={`nav-tab ${activeView === 'evaluation' ? 'is-active' : ''}`} onClick={() => onViewChange('evaluation')}>
            <BarChart3 size={16} />
            <span>Evaluation Report</span>
          </button>
        </nav>
        <div className="workspace-caption"><span className="caption-pip" /> Private workspace</div>
      </div>
    </header>
  );
}
