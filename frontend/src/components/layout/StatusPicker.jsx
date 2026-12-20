// src/components/layout/StatusPicker.jsx — A staff member sets their own Busy or Away (spec R74; owner, 20 Dec 2026).
// It only tells colleagues: nothing else changes with it. Every choice ends on its own; the server works out when.
// Used on the person's own row in the Team list, and in Settings → Profile (staff only).

import { useState } from 'react';
import { setMyStatus } from '../../services/staffService';
import { SelectBox } from '../common/FormControls';
import { Button } from '../common/Button';
import { fieldCls } from '../../utils/formFields';

const BUSY = [['1h', 'For 1 hour'], ['2h', 'For 2 hours'], ['4h', 'For 4 hours'], ['today', 'For the rest of today']];
const AWAY = [['1', 'Until tomorrow'], ['3', 'For 3 days'], ['7', 'For a week']];
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// The next days in India, where the team is: "Tue 23 Dec", with its YYYY-MM-DD, from 2 to 31 days ahead
function laterDays() {
  const today = new Date(Date.now() + 330 * 60000);
  return Array.from({ length: 30 }, (_, i) => {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + i + 2));
    return [d.toISOString().slice(0, 10), `${DAY_NAMES[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`];
  });
}

// Busy or Away, in words with a dot, so it never relies on colour alone
export function StatusLine({ status, className = '' }) {
  if (!status?.StatusText) return null;
  const busy = status.Status === 'Busy';
  return (
    <span className={`inline-flex items-center gap-1.5 min-w-0 ${busy ? 'text-warning-300' : 'text-slate-400'} ${className}`}>
      <span className={`w-2 h-2 rounded-full shrink-0 ${busy ? 'bg-warning-500' : 'bg-slate-500'}`} aria-hidden="true" />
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
