import { i18nT } from "../../i18n";
// src/components/layout/PageHeader.jsx — How every page opens: the page title in the serif, one line about the page, and
// at most one main action on the right. No band and no box: it sits on the page, lined up with the content below it.

// context: a small line above the title (a way back, or whose page it is)
// compact: for work screens where the content should start high on the screen
export function PageHeader({
  context,
  title,
  description,
  meta,
  actions,
  compact = false,
  children
}) {
  return <header>
      <div className={`max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 ${compact ? 'pt-5 pb-4' : 'pt-6 sm:pt-8 pb-5'} flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4`}>
        <div className="min-w-0">
          {context && <div className="mb-1 text-[13px] leading-5 text-slate-500">{context}</div>}
          <h1 className="page-title">{i18nT(title)}</h1>
          {description && <p className="mt-1.5 text-sm text-slate-400 max-w-2xl text-pretty">{i18nT(description)}</p>}
          {meta && <div className="mt-2 text-sm text-slate-400">{i18nT(meta)}</div>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2 flex-shrink-0">{actions}</div>}
      </div>
      {children}
    </header>;
}
