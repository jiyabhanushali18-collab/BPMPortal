// src/components/family/HomeAddressCard.jsx — The household's home address, with a way to change it (any member can)

import { useState, useEffect } from 'react';
import { fetchAddress, saveAddress } from '../../services/familyService';
import { AddressFields } from './AddressFields';
import { EMPTY_ADDRESS, addressComplete, addressProblems } from '../../utils/address';
import { Card } from '../common/Card';
import { Button } from '../common/Button';
import { Pencil } from 'lucide-react';

export function HomeAddressCard({ onSaved }) {
  const [saved, setSaved] = useState(null); // null = still loading
  const [draft, setDraft] = useState(EMPTY_ADDRESS);
  const [editing, setEditing] = useState(false);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchAddress()
      .then((a) => { const full = { ...EMPTY_ADDRESS, ...a }; setSaved(full); setDraft(full); setEditing(!addressComplete(full)); })
      .catch(() => setSaved(EMPTY_ADDRESS));
  }, []);

  if (saved === null) return null;

  const change = (name, value) => {
    setDraft((prev) => ({ ...prev, [name]: value }));
    setErrors((prev) => ({ ...prev, [name]: undefined }));
  };

  const save = async () => {
    const found = addressProblems(draft);
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) { document.getElementById(`address-${first}`)?.focus(); return; }
    setBusy(true);
    setError(null);
    try {
      const res = await saveAddress(draft);
      if (res?.success) { setSaved(draft); setEditing(false); onSaved?.(res.message); }
      else setError(res?.message || 'We could not save the address. Please try again.');
    } catch (err) {
      setError(err.message || 'We could not save the address. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card glass className="p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-base font-semibold text-white">Home address</h3>
        {!editing && (
          <Button variant="secondary" size="sm" icon={Pencil} onClick={() => setEditing(true)}>Change</Button>
        )}
      </div>

      {editing ? (
        <>
          <p className="mt-1 text-sm text-slate-400">One address for the whole family.</p>
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-5">
            <AddressFields value={draft} errors={errors} onChange={change} />
          </div>
          {error && <p role="alert" className="mt-3 text-sm text-danger-400">{error}</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="primary" onClick={save} isLoading={busy}>Save address</Button>
            {addressComplete(saved) && <Button variant="ghost" onClick={() => { setDraft(saved); setErrors({}); setEditing(false); }} disabled={busy}>Cancel</Button>}
          </div>
        </>
      ) : (
        <address className="mt-2 not-italic text-sm text-slate-300 leading-relaxed">
          {saved.house}, {saved.street}<br />
          {saved.area}, {saved.landmark}<br />
          PIN {saved.pincode}
        </address>
      )}
    </Card>
  );
}
