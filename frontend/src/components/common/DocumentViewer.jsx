// src/components/common/DocumentViewer.jsx — Shows a document on the same page, in a window over it.
// Used wherever a document can be viewed, so a document never opens in a new tab. See hooks/useDocumentViewer.

import { useRef, useEffect } from 'react';
import { Spinner } from './Spinner';
import { X, Download } from 'lucide-react';

export function DocumentViewer({ title, url, type, loading, error, onClose }) {
  const closeRef = useRef(null);

  // Escape closes it, the page behind does not scroll, and the Close button is where focus starts
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  const isImage = type?.startsWith('image/');
  // Many phones cannot show a PDF inside a page; browsers that cannot say so, and then we offer a download instead of a blank box
  const pdfInline = typeof navigator === 'undefined' || navigator.pdfViewerEnabled !== false;
  const noInline = (
    <div className="h-full flex flex-col items-center justify-center gap-3 p-6 text-center bg-slate-950">
      <p className="text-sm text-slate-300 max-w-xs">This device cannot show this file inside the page.</p>
      <a
        href={url}
        download={title}
        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-500 text-on-brand text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
      >
        <Download className="w-4 h-4" aria-hidden="true" />
        Download to view
      </a>
    </div>
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex bg-black/70 sm:p-6 animate-fade-in"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="flex flex-col flex-1 min-h-0 w-full max-w-5xl mx-auto sm:rounded-xl glass-panel overflow-hidden shadow-raised">
        <header className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3 border-b border-slate-800">
          <h2 className="min-w-0 truncate text-sm sm:text-base font-semibold text-white">{title}</h2>
          <div className="flex items-center gap-1 flex-shrink-0">
            {url && (
              <a
                href={url}
                download={title}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-sm text-slate-300 hover:text-white hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                <span className="hidden sm:inline">Download</span>
              </a>
            )}
            <button
              ref={closeRef}
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-sm text-slate-200 hover:text-white hover:bg-slate-800 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
            >
              <X className="w-4 h-4" aria-hidden="true" />
              Close
            </button>
          </div>
        </header>

        <div className="flex-1 min-h-0 bg-slate-950">
          {loading && (
            <div className="h-full flex flex-col items-center justify-center gap-3">
              <Spinner size="lg" className="text-brand-400" />
              <p className="text-sm text-slate-400">Opening the document…</p>
            </div>
          )}
          {error && (
            <div className="h-full flex items-center justify-center p-6">
              <p role="alert" className="text-sm text-danger-400 text-center">{error}</p>
            </div>
          )}
          {url && isImage && (
            <div className="h-full overflow-auto flex items-start justify-center p-4">
              <img src={url} alt={title} className="max-w-full h-auto" />
            </div>
          )}
          {url && !isImage && (pdfInline ? (
            // If the browser still cannot draw it, the message inside is shown instead of a blank box
            <object data={url} type={type || 'application/pdf'} aria-label={title} className="w-full h-full bg-white">
              {noInline}
            </object>
          ) : noInline)}
        </div>
      </div>
    </div>
  );
}
