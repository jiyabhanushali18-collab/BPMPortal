// src/components/layout/StatusPicker.jsx — A staff member sets their own Busy or Away (spec R74; owner, 20 Dec 2026).
// It only tells colleagues: nothing else changes with it. Every choice ends on its own; the server works out when.
// Used in Settings → Profile (staff only). The quick way is the menu on your picture in the top bar (AccountMenu.jsx).

import { useState } from 'react';
import { setMyStatus } from '../../services/staffService';
import { SelectBox } from '../common/FormControls';
import { Button } from '../common/Button';
import { fieldCls } from '../../utils/formFields';
import { PresenceBadge } from './Presence';
import { presenceKind, presenceTone, BUSY, AWAY, laterDays } from '../../utils/presence';

// Busy or Away, in words with the presence badge (Presence.jsx), so it never relies on colour alone
export function StatusLine({ status, className = '' }) {
  if (!status?.StatusText) return null;
  const kind = presenceKind(status, false);
  return (
    <span className={`inline-flex items-center gap-1.5 min-w-0 ${presenceTone(kind)} ${className}`}>
      <PresenceBadge kind={kind} size="xs" className="shrink-0 ring-0" />
      <span className="truncate">{status.StatusText}</span>
    </span>
  );
}

// `status` is the current one ({ Status, StatusText } or null); `onSaved(status, message)` after a change
export function StatusPicker({ status, onSaved, onCancel, idPrefix = 'status' }) {
  const [kind, setKind] = useState(status?.Status || 'Busy');
  const [busyFor, setBusyFor] = useState('1h');
  const [awayFor, setAwayFor] = useState('1');
  const [saving, setSaving] = useState(null);
  const [error, setError] = useState(null);
  const days = laterDays();

  const save = async (choice, which) => {
    setSaving(which);
    setError(null);
    try {
      const res = await setMyStatus(choice);
      onSaved?.(res.status || null, res.message);
    } catch (err) {
      setError(err.message || 'We could not save your status. Please try again.');
    } finally {
      setSaving(null);
    }
  };
  const chosen = kind === 'Busy'
    ? { kind: 'Busy', for: busyFor }
    : /^\d{4}-/.test(awayFor) ? { kind: 'Away', until: awayFor } : { kind: 'Away', days: Number(awayFor) };

  return (
    <div className="flex flex-col gap-3 text-left">
      {status?.StatusText && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm">
          <span className="text-slate-400">Now: <StatusLine status={status} className="align-middle" /></span>
          <Button size="sm" variant="ghost" onClick={() => save({ kind: null }, 'clear')} isLoading={saving === 'clear'} disabled={Boolean(saving)}>Clear status</Button>
        </div>
      )}
      <div role="group" aria-label="Busy or away" className="grid grid-cols-2 gap-1 rounded-lg border border-slate-700 p-1">
        {[['Busy', 'Busy'], ['Away', 'Away']].map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={kind === value}
            onClick={() => setKind(value)}
            className={`min-h-9 rounded-md text-sm cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ${
              kind === value ? 'bg-slate-800 text-white font-medium' : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <div>
        <label htmlFor={`${idPrefix}-for`} className="sr-only">For how long</label>
        {kind === 'Busy' ? (
          <SelectBox id={`${idPrefix}-for`} value={busyFor} onChange={(e) => setBusyFor(e.target.value)} className={`${fieldCls} w-full`}>
            {BUSY.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </SelectBox>
        ) : (
          <SelectBox id={`${idPrefix}-for`} value={awayFor} onChange={(e) => setAwayFor(e.target.value)} className={`${fieldCls} w-full`}>
            {AWAY.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            <optgroup label="Or until">
              {days.map(([v, l]) => <option key={v} value={v}>Until {l}</option>)}
            </optgroup>
          </SelectBox>
        )}
        <p className="mt-1.5 text-xs text-slate-500">It ends on its own. Colleagues see it in the Team list; nothing else changes.</p>
      </div>
      {error && <p role="alert" className="text-sm text-danger-400">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => save(chosen, 'save')} isLoading={saving === 'save'} disabled={Boolean(saving)}>Set status</Button>
        {onCancel && <Button size="sm" variant="ghost" onClick={onCancel} disabled={Boolean(saving)}>Cancel</Button>}
      </div>
    </div>
  );
}
