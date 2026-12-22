import { i18nT, useTr } from "../../i18n";
// CorrectHousehold.jsx — The Verifier corrects the household's own details on the call, while the family waits (spec §4.5)
// Split the way the rule is: the house, street, area and landmark can be fixed freely; the city, state, PIN code,
// business, ration card and the number of people only after checking them, and then the Verifier says how. A changed box
// says what it was, and the summary shows what the family will see. The server checks everything again with the family
// address form's own rules.
import { useMemo, useState } from 'react';
import { correctHousehold } from '../../services/staffService';
import { fieldCls, errorCls, labelCls } from '../../utils/formFields';
import { CorrectionFrame, Part, Was, ReasonPicker, SaveBar } from './correctionParts';
import { plain, changedCls } from '../../utils/corrections';
const FREE = [['House', 'House or flat'], ['Street', 'Street'], ['Area', 'Area'], ['Landmark', 'Landmark']];
const FIELD_ERRORS = ['address', 'family', 'reason'];
function Box({
  id,
  label,
  was,
  now,
  error,
  className = '',
  children
}) {
  const tr = useTr();
  const changed = plain(was) !== plain(now);
  return <div className={`min-w-0 ${className}`}>
      <label htmlFor={id} className={labelCls}>{tr(label)}</label>
      {children(fieldCls + (error ? errorCls : changed ? changedCls : ''))}
      <Was changed={changed} was={was} />
    </div>;
}
export function CorrectHousehold({
  family,
  lists,
  onCancel,
  onDone
}) {
  const tr = useTr();
  const start = useMemo(() => family.Address || {}, [family.Address]);
  const [address, setAddress] = useState({
    House: start.House || '',
    Street: start.Street || '',
    Area: start.Area || '',
    Landmark: start.Landmark || '',
    City: start.City || '',
    State: start.State || '',
    Pincode: start.Pincode || ''
  });
  const [businessType, setBusinessType] = useState(family.BusinessType || '');
  const [businessAddress, setBusinessAddress] = useState(family.BusinessAddress || '');
  const [rationCard, setRationCard] = useState(family.RationCard || '');
  const [memberCount, setMemberCount] = useState(family.MemberCount ? String(family.MemberCount) : '');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [field, setField] = useState(null);
  const set = key => e => setAddress(a => ({
    ...a,
    [key]: e.target.value
  }));
  const pin = address.Pincode.replace(/\s/g, '');
  const count = family.MemberCount ? String(family.MemberCount) : '';

  // What will change, in the words the family will see, and whether it needs to be checked first
  const changes = useMemo(() => [...FREE.map(([key, label]) => [label, start[key], address[key], false]), ['City or village', start.City, address.City, true], ['State', start.State, address.State, true], ['PIN code', start.Pincode, pin, true], ['Business or work', family.BusinessType, businessType, true], ['Business address', family.BusinessAddress, businessAddress, true], ['Ration card', family.RationCard, rationCard, true], ['Number of people in the family', count, memberCount, true]].filter(([, was, now]) => plain(was) !== plain(now)), [start, address, pin, family, businessType, businessAddress, rationCard, count, memberCount]);
  const needsReason = changes.some(([,,, needs]) => needs);
  const save = async () => {
    setBusy(true);
    setError(null);
    setField(null);
    try {
      const res = await correctHousehold(family.FamilyID, {
        house: address.House,
        street: address.Street,
        area: address.Area,
        landmark: address.Landmark,
        city: address.City,
        state: address.State,
        pincode: address.Pincode,
        businessType,
        businessAddress,
        rationCard,
        memberCount,
        reason: needsReason ? reason : ''
      });
      onDone?.(res?.message || 'The family’s details were corrected.');
    } catch (err) {
      setError(err.message || 'We could not save the correction. Please try again.');
      setField(err.data?.field || null);
      setBusy(false);
    }
  };
  const addressError = field === 'address' ? error : null;
  const familyError = field === 'family' ? error : null;
  return <CorrectionFrame id="correct-household" title={tr("Correct the family’s details")} busy={busy} onCancel={onCancel} note="Change only what you checked with the family on the call or on a document. The family is told exactly what you changed.">

      <Part id="home-free" title={tr("Spelling in the home address")} note="Fix the house, street, area and landmark freely.">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {FREE.map(([key, label]) => <Box key={key} id={`home-${key}`} label={label} was={start[key]} now={address[key]} error={addressError}>
              {cls => <input id={`home-${key}`} className={cls} value={address[key]} onChange={set(key)} autoComplete="off" />}
            </Box>)}
        </div>
        {addressError && <p className="text-sm text-danger-400">{addressError}</p>}
      </Part>

      <Part id="home-checked" title={tr("Place, business, ration card and family size")} note="Change these only after checking the ration card or another document, or confirming with the family on the call. You will be asked how you checked.">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Box id="home-City" label={tr("City or village")} was={start.City} now={address.City} error={addressError}>
            {cls => <input id="home-City" className={cls} value={address.City} onChange={set('City')} autoComplete="off" />}
          </Box>
          <Box id="home-State" label={tr("State")} was={start.State} now={address.State} error={addressError}>
            {cls => <select id="home-State" className={cls} value={address.State} onChange={set('State')}>
                <option value="">{i18nT("Choose…")}</option>
                {lists.states.map(s => <option key={s} value={s}>{tr(s)}</option>)}
              </select>}
          </Box>
          <Box id="home-Pincode" label={tr("PIN code")} was={start.Pincode} now={pin} error={addressError}>
            {cls => <input id="home-Pincode" inputMode="numeric" autoComplete="off" className={cls} value={address.Pincode} onChange={e => setAddress(a => ({
            ...a,
            Pincode: e.target.value.replace(/[^\d ]/g, '').slice(0, 7)
          }))} />}
          </Box>
          <Box id="home-count" label={tr("Number of people in the family")} was={count} now={memberCount} error={familyError}>
            {cls => <input id="home-count" inputMode="numeric" autoComplete="off" className={cls} value={memberCount} onChange={e => setMemberCount(e.target.value.replace(/\D/g, '').slice(0, 2))} />}
          </Box>
          <Box id="home-business" label={tr("Business or work")} was={family.BusinessType || 'Not given'} now={businessType || 'Not given'}>
            {cls => <select id="home-business" className={cls} value={businessType} onChange={e => setBusinessType(e.target.value)}>
                <option value="">{i18nT("Not given")}</option>
                {lists.businessTypes.map(b => <option key={b} value={b}>{tr(b)}</option>)}
              </select>}
          </Box>
          <Box id="home-ration" label={tr("Ration card")} was={family.RationCard || 'Not given'} now={rationCard || 'Not given'}>
            {cls => <select id="home-ration" className={cls} value={rationCard} onChange={e => setRationCard(e.target.value)}>
                <option value="">{i18nT("Not given")}</option>
                {lists.rationCards.map(r => <option key={r} value={r}>{tr(r)}</option>)}
              </select>}
          </Box>
          <Box id="home-business-address" label={tr("Business address")} className="sm:col-span-2" was={family.BusinessAddress} now={businessAddress}>
            {cls => <input id="home-business-address" className={cls} value={businessAddress} onChange={e => setBusinessAddress(e.target.value)} autoComplete="off" />}
          </Box>
        </div>
        {familyError && <p className="text-sm text-danger-400">{familyError}</p>}
        {needsReason && <ReasonPicker name="home-reason" reasons={lists.homeReasons} value={reason} onChange={setReason} error={field === 'reason' ? error : null} />}
      </Part>

      <SaveBar changes={changes} needsReason={needsReason} reason={reason} busy={busy} error={error && !FIELD_ERRORS.includes(field) ? error : null} onSave={save} onCancel={onCancel} />
    </CorrectionFrame>;
}