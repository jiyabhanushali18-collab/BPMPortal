import { useTr } from "../../i18n";
// src/components/common/Stat.jsx — One figure in a card: what it counts, the number, and a short note.
// ink: the soft green card, for the one figure that matters most on the page. Never more than one.

export function Stat({
  label,
  value,
  note,
  ink = false,
  className = '',
  children
}) {
  const tr = useTr();
  return <div className={`rounded-xl px-4 py-3.5 sm:px-5 sm:py-4 min-w-0 ${ink ? 'surface-ink' : 'glass-panel'} ${className}`}>
      <p className={`text-[13px] leading-5 ${ink ? 'text-ink-200' : 'text-slate-400'}`}>{tr(label)}</p>
      <p className={`figure mt-0.5 break-words ${ink ? '!text-on-brand' : ''}`}>{typeof value === 'string' ? tr(value) : value}</p>
      {note && <p className={`mt-0.5 text-[13px] leading-5 ${ink ? 'text-ink-200' : 'text-slate-500'}`}>{tr(note)}</p>}
      {children}
    </div>;
}
