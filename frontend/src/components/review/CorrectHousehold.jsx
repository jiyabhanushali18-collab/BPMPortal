// CorrectHousehold.jsx — The Verifier corrects the household's own details on the call, while the family waits (spec §4.5)
// The house, street, area and landmark need no reason; the city, state, PIN code, business, ration card and the number
// of people need one, chosen from the server's list. Before saving, the Verifier sees exactly what will change, and that
// the family will be told. The server checks everything again with the family address form's own rules.
import { useMemo, useState } from 'react';
import { Info } from 'lucide-react';
import { Button } from '../common/Button';
import { correctHousehold } from '../../services/staffService';
import { fieldCls, errorCls, labelCls } from '../../utils/formFields';

// [key, label, needs a reason]
const ADDRESS = [['House', 'House or flat', false], ['Street', 'Street', false], ['Area', 'Area', false], ['Landmark', 'Landmark', false], ['City', 'City or village', true]];
const plain = (v) => String(v ?? '').trim().replace(/\s+/g, ' ');

export function CorrectHousehold({ family, lists, onCancel, onDone }) {
  const start = useMemo(() => family.Address || {}, [family.Address]);
  const [address, setAddress] = useState({
    House: start.House || '', Street: start.Street || '', Area: start.Area || '', Landmark: start.Landmark || '',
    City: start.City || '', State: start.State || '', Pincode: start.Pincode || '',
  });
  const [businessType, setBusinessType] = useState(family.BusinessType || '');
  const [businessAddress, setBusinessAddress] = useState(family.BusinessAddress || '');
  const [rationCard, setRationCard] = useState(family.RationCard || '');
  const [memberCount, setMemberCount] = useState(family.MemberCount ? String(family.MemberCount) : '');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [field, setField] = useState(null);
  const set = (key) => (e) => setAddress((a) => ({ ...a, [key]: e.target.value }));

  // What will change, in the words the family will see, and whether a reason is needed
  const changes = useMemo(() => {
    const rows = [
      ...ADDRESS.map(([key, label, needs]) => [label, start[key], address[key], needs]),
      ['State', start.State, address.State, true],
      ['PIN code', start.Pincode, address.Pincode.replace(/\s/g, ''), true],
      ['Business or work', family.BusinessType, businessType, true],
      ['Business address', family.BusinessAddress, businessAddress, true],
      ['Ration card', family.RationCard, rationCard, true],
      ['Number of people in the family', family.MemberCount ? String(family.MemberCount) : '', memberCount, true],
    ];
    return rows.filter(([, was, now]) => plain(was) !== plain(now));
  }, [start, address, family, businessType, businessAddress, rationCard, memberCount]);
  const needsReason = changes.some(([, , , needs]) => needs);

  const save = async () => {
    setBusy(true);
    setError(null);
    setField(null);
    try {
      const res = await correctHousehold(family.FamilyID, {
        house: address.House, street: address.Street, area: address.Area, landmark: address.Landmark, city: address.City, state: address.State, pincode: address.Pincode,
        businessType, businessAddress, rationCard, memberCount, reason: needsReason ? reason : '',
      });
      onDone?.(res?.message || 'The family’s details were corrected.');
    } catch (err) {
      setError(err.message || 'We could not save the correction. Please try again.');
      setField(err.data?.field || null);
      setBusy(false);
    }
  };

  return (
    <div className="mt-1 rounded-xl border border-brand-800/60 bg-slate-950/40 p-4 sm:p-5 flex flex-col gap-4" role="group" aria-labelledby="correct-household">
      <div>
        <h3 id="correct-household" className="text-sm font-semibold text-white">Correct the family’s details</h3>
        <p className="mt-1 flex items-start gap-2 text-xs text-slate-400">
          <Info className="w-3.5 h-3.5 mt-0.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>Fix only what you checked with the family on the call or on a document. The family is told exactly what you changed.</span>
        </p>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className={labelCls}>Home address</legend>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {ADDRESS.map(([key, label]) => (
            <div key={key} className="min-w-0">
              <label htmlFor={`home-${key}`} className="block text-xs text-slate-400 mb-1">{label}</label>
              <input id={`home-${key}`} className={fieldCls + (field === 'address' ? errorCls : '')} value={address[key]} onChange={set(key)} autoComplete="off" />
            </div>
          ))}
          <div className="min-w-0">
            <label htmlFor="home-State" className="block text-xs text-slate-400 mb-1">State</label>
            <select id="home-State" className={fieldCls + (field === 'address' ? errorCls : '')} value={address.State} onChange={set('State')}>
              <option value="">Choose…</option>
              {lists.states.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div className="min-w-0">
            <label htmlFor="home-Pincode" className="block text-xs text-slate-400 mb-1">PIN code</label>
            <input id="home-Pincode" inputMode="numeric" className={fieldCls + (field === 'address' ? errorCls : '')} value={address.Pincode}
              onChange={(e) => setAddress((a) => ({ ...a, Pincode: e.target.value.replace(/[^\d ]/g, '').slice(0, 7) }))} />
          </div>
        </div>
        {field === 'address' && <p className="text-sm text-danger-400">{error}</p>}
      </fieldset>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="min-w-0">
          <label htmlFor="home-business" className={labelCls}>Business or work</label>
          <select id="home-business" className={fieldCls} value={businessType} onChange={(e) => setBusinessType(e.target.value)}>
            <option value="">Not given</option>
            {lists.businessTypes.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
        </div>
        <div className="min-w-0">
          <label htmlFor="home-ration" className={labelCls}>Ration card</label>
          <select id="home-ration" className={fieldCls} value={rationCard} onChange={(e) => setRationCard(e.target.value)}>
            <option value="">Not given</option>
            {lists.rationCards.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </div>
        <div className="min-w-0 sm:col-span-2">
          <label htmlFor="home-business-address" className={labelCls}>Business address</label>
          <input id="home-business-address" className={fieldCls} value={businessAddress} onChange={(e) => setBusinessAddress(e.target.value)} autoComplete="off" />
        </div>
        <div className="min-w-0">
          <label htmlFor="home-count" className={labelCls}>Number of people in the family</label>
          <input id="home-count" type="number" min="1" max="30" inputMode="numeric" className={fieldCls + (field === 'family' ? errorCls : '')} value={memberCount}
            onChange={(e) => setMemberCount(e.target.value.replace(/\D/g, '').slice(0, 2))} />
        </div>
      </div>
      {field === 'family' && <p className="text-sm text-danger-400">{error}</p>}

      {changes.length > 0 && (
        <div className="rounded-lg border border-slate-800 px-4 py-3">
          <p className="text-xs font-medium text-slate-400 mb-1.5">What will change (the family sees this)</p>
          <ul className="flex flex-col gap-1 text-sm">
            {changes.map(([what, was, now]) => (
              <li key={what} className="text-slate-200 break-words">
                <span className="text-slate-400">{what}:</span> {was || 'not given'} <span aria-hidden="true">→</span><span className="sr-only">to</span> <span className="font-medium text-white">{now || 'not given'}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {needsReason && (
        <fieldset className="flex flex-col gap-2">
          <legend className={labelCls}>How did you check this?</legend>
          <p className="-mt-1 text-xs text-slate-400">Needed for the city, state, PIN code, business, ration card or number of people. If you could not check it, send the family back instead.</p>
          {lists.homeReasons.map((r) => (
            <label key={r} className={`flex items-center gap-3 rounded-lg border px-3 py-2.5 cursor-pointer text-sm ${reason === r ? 'border-brand-500 bg-brand-950/30 text-white' : 'border-slate-700 text-slate-200 hover:bg-slate-800'}`}>
              <input type="radio" name="home-reason" checked={reason === r} onChange={() => setReason(r)} className="accent-brand-500" />
              {r}
            </label>
          ))}
          {field === 'reason' && <p className="text-sm text-danger-400">{error}</p>}
        </fieldset>
      )}

      {error && !['address', 'family', 'reason'].includes(field) && <p role="alert" className="text-sm text-danger-400">{error}</p>}
      {error && field && <p role="alert" className="sr-only">{error}</p>}

      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="primary" onClick={save} isLoading={busy} disabled={changes.length === 0 || (needsReason && !reason)}>
          Save correction
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel} disabled={busy}>Cancel</Button>
        {changes.length === 0 && <span className="text-xs text-slate-500">Nothing changed yet.</span>}
      </div>
    </div>
  );
}
