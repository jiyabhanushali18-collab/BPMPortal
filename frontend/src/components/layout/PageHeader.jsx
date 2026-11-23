// src/components/layout/PageHeader.jsx — How every page opens: a small line of context, the page title, one line about
// the page, and at most one main action on the right. No coloured band: the page starts on the page background.

// compact: for work screens where the content should start high on the screen
export function PageHeader({ context, title, description, meta, actions, compact = false, children }) {
  return (
    <header className="border-b border-slate-800">
      <div className={`max-w-6xl mx-auto px-4 sm:px-6 ${compact ? 'pt-5 pb-4' : 'pt-8 pb-6'} flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4`}>
        <div className="min-w-0">
          {context && <p className="text-sm text-slate-500">{context}</p>}
          <h1 className={`${context ? 'mt-1 ' : ''}text-2xl sm:text-[28px] sm:leading-9 font-semibold text-white`}>{title}</h1>
          {description && <p className="mt-2 text-sm text-slate-400 max-w-2xl">{description}</p>}
          {meta && <div className="mt-3 text-sm text-slate-400">{meta}</div>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2 flex-shrink-0">{actions}</div>}
      </div>
      {children}
    </header>
  );
}
