// src/components/layout/FormPage.jsx — A full page for a form: header band, content, optional side panel, fixed action bar

import { ArrowLeft } from 'lucide-react';

export function FormPage({ backLabel, onBack, title, subtitle, headerExtra, aside, wide = false, actions, children }) {
  return (
    <div className="w-full animate-fade-in">
      {/* Header band, same style as the other pages */}
      <section className="bg-brand-950 border-b border-brand-900">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-5 pb-6">
          <button
            type="button"
            onClick={onBack}
            className="-ml-2 px-2 py-1 inline-flex items-center gap-1.5 rounded-lg text-sm text-brand-300 hover:text-brand-200 hover:bg-brand-900/50 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            {backLabel}
          </button>
          <h2 className="mt-3 text-2xl sm:text-3xl font-bold font-display tracking-tight text-white">{title}</h2>
          {subtitle && <p className="mt-1.5 text-sm text-slate-400 max-w-xl">{subtitle}</p>}
          {headerExtra}
        </div>
      </section>

      {/* Content */}
      <div
        className={`max-w-6xl mx-auto px-4 sm:px-6 py-8 grid grid-cols-1 gap-8 items-start ${
          aside ? 'lg:grid-cols-[minmax(0,1fr)_19rem]' : wide ? 'lg:grid-cols-[minmax(0,1fr)]' : 'lg:grid-cols-[minmax(0,42rem)]'
        }`}
      >
        <div className="min-w-0 flex flex-col gap-6">{children}</div>
        {aside && <aside className="hidden lg:block lg:sticky lg:top-6">{aside}</aside>}
      </div>

      {/* Action bar stays in view while the page scrolls */}
      {actions && (
        <div className="sticky bottom-0 z-20 border-t border-slate-800 bg-slate-950/95 backdrop-blur">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
            {actions}
          </div>
        </div>
      )}
    </div>
  );
}

// A titled group of fields inside a form page
export function FormSection({ title, description, children }) {
  return (
    <section className="rounded-xl glass-panel p-5 sm:p-6">
      {title && (
        <div className="mb-5">
          <h3 className="text-base font-semibold text-white">{title}</h3>
          {description && <p className="mt-1 text-sm text-slate-400">{description}</p>}
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-5">{children}</div>
    </section>
  );
}
