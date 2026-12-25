import { i18nT } from "../../i18n";
// src/components/layout/FormPage.jsx — A full page for a form: title, content, optional side panel, fixed action bar

import { ArrowLeft } from 'lucide-react';
export function FormPage({
  backLabel,
  onBack,
  title,
  subtitle,
  lead,
  headerActions,
  headerExtra,
  aside,
  wide = false,
  actions,
  children
}) {
  return <div className="w-full animate-fade-in">
      {/* Page header: back link, title, one line of context (the same pattern as PageHeader) */}
      <section>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-5 sm:pt-6 pb-5">
          <button type="button" onClick={onBack} className="-ml-2 h-8 px-2 inline-flex items-center gap-1.5 rounded-lg text-sm text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">
            <ArrowLeft className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
            {i18nT(backLabel)}
          </button>
          <div className="mt-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="min-w-0 flex items-center gap-4">
              {lead}
              <div className="min-w-0">
                <h1 className="page-title">{i18nT(title)}</h1>
                {subtitle && <div className="mt-1.5 text-sm text-slate-400 max-w-2xl text-pretty">{typeof subtitle === 'string' ? i18nT(subtitle) : subtitle}</div>}
              </div>
            </div>
            {headerActions && <div className="flex flex-wrap items-center gap-2 flex-shrink-0">{headerActions}</div>}
          </div>
          {headerExtra}
        </div>
      </section>

      {/* Content */}
      <div className={`max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-10 grid grid-cols-1 gap-6 items-start ${aside ? 'lg:grid-cols-[minmax(0,1fr)_19rem]' : wide ? 'lg:grid-cols-[minmax(0,1fr)]' : 'lg:grid-cols-[minmax(0,44rem)]'}`}>
        <div className="min-w-0 flex flex-col gap-4">{children}</div>
        {aside && <aside className="hidden lg:block lg:sticky lg:top-20">{aside}</aside>}
      </div>

      {/* Action bar stays in view while the page scrolls */}
      {actions && <div className="sticky bottom-0 z-20 border-t border-slate-800 ocean-topbar backdrop-blur">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex items-center justify-between gap-3">
            {actions}
          </div>
        </div>}
    </div>;
}

// A titled group of fields inside a form page
export function FormSection({
  title,
  description,
  children
}) {
  return <section className="rounded-xl glass-panel p-5 sm:p-6">
      {title && <div className="mb-5">
          <h3 className="card-title">{i18nT(title)}</h3>
          {description && <p className="mt-1 text-sm text-slate-400">{i18nT(description)}</p>}
        </div>}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-5">{children}</div>
    </section>;
}