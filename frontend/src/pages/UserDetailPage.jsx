// src/pages/UserDetailPage.jsx — Admin → Users → one person, on a page of their own: who they are, their role (changed
// here), their family and the people in it, the family's applications and data requests, and what they did lately.
// Never income, phone, address, date of birth (the age only) or documents. Opening it is recorded in the activity log.

import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import { fetchUser } from '../services/staffService';
import { PageHeader } from '../components/layout/PageHeader';
import { StatusLine } from '../components/layout/Presence';
import { Badge } from '../components/common/Badge';
import { Alert } from '../components/common/Alert';
import { Spinner } from '../components/common/Spinner';
import { PersonDetail } from './AdminPage';
import { formatAmount, formatDate, statusLabel, WORKFLOW_STEPS } from '../utils/applications';
import { relationOf } from '../utils/family';
import { ROLE_LABELS, isStaffRole } from '../utils/roles';
import { reviewPath } from '../utils/routes';

const ROLE_TAG = {
  Admin: 'admin',
  Verifier: 'info',
  Committee: 'brand',
  'Education Committee Member': 'brand',
  'Account Committee Member': 'brand',
  Trustee: 'success',
  'Education Trustee': 'success',
  'Account Trustee': 'success',
};
const FAMILY_STATUS = {
  Accepted: { label: 'Accepted', dot: 'bg-success-500' },
  Pending: { label: 'Waiting to be accepted', dot: 'bg-warning-500' },
  'Not accepted': { label: 'Not accepted', dot: 'bg-danger-500' },
  none: { label: 'Not registered yet', dot: 'bg-slate-600' },
};
const REQUEST_KIND = { correction: 'Correct something', erasure: 'Delete our data', complaint: 'Question or complaint' };
const money = (n) => formatAmount(n) || '₹0';

function Status({ value }) {
  const s = FAMILY_STATUS[value] || FAMILY_STATUS.none;
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} aria-hidden="true" />{s.label}
    </span>
  );
}

// A titled table. On a wide screen a real table; on a phone each row becomes a short list of "label: value", so
// nothing scrolls sideways. columns: [{ key, label, cell(row), right?, nowrap? }]
function DataTable({ id, title, count, columns, rows, empty, rowLink }) {
  return (
    <section className="rounded-xl glass-panel overflow-hidden" aria-labelledby={id}>
      <h2 id={id} className="px-5 pt-4 pb-3 text-base font-semibold text-white">
        {title}{count !== undefined && <span className="ml-2 text-sm font-normal text-slate-500 tabular-nums">{count}</span>}
      </h2>
      {rows.length === 0 ? (
        <p className="px-5 pb-5 text-sm text-slate-400">{empty}</p>
      ) : (
        <>
          <table className="hidden md:table w-full text-sm">
            <thead>
              <tr className="border-y border-slate-800 bg-slate-950/40 text-xs text-slate-500">
                {columns.map((c) => <th key={c.key} scope="col" className={`px-5 py-2 font-normal ${c.right ? 'text-right' : 'text-left'}`}>{c.label}</th>)}
                {rowLink && <th scope="col" className="w-8"><span className="sr-only">Open</span></th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {rows.map((r, i) => (
                <tr key={i} className={rowLink ? 'group relative hover:bg-slate-800/40' : ''}>
                  {columns.map((c, j) => (
                    <td key={c.key} className={`px-5 py-2.5 align-top ${c.right ? 'text-right tabular-nums' : ''} ${c.nowrap || c.right ? 'whitespace-nowrap' : ''} ${j === 0 ? 'text-white' : 'text-slate-300'}`}>
                      {j === 0 && rowLink ? (
                        <Link to={rowLink(r)} className="rounded group-hover:text-brand-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 after:absolute after:inset-0">{c.cell(r)}</Link>
                      ) : c.cell(r)}
                    </td>
                  ))}
                  {rowLink && <td className="pr-4 align-middle"><ChevronRight className="w-4 h-4 text-slate-600 group-hover:text-brand-300" aria-hidden="true" /></td>}
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="md:hidden border-t border-slate-800 divide-y divide-slate-800">
            {rows.map((r, i) => (
              <li key={i} className="px-5 py-3">
                {rowLink
                  ? <Link to={rowLink(r)} className="text-sm font-medium text-white hover:text-brand-300 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">{columns[0].cell(r)}</Link>
                  : <p className="text-sm font-medium text-white">{columns[0].cell(r)}</p>}
                <dl className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-xs">
                  {columns.slice(1).map((c) => (
                    <div key={c.key} className="contents">
                      <dt className="text-slate-500">{c.label}</dt>
                      <dd className="text-slate-300 break-words">{c.cell(r)}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

export function UserDetailPage() {
  const { memberId } = useParams();
  const location = useLocation();
  // Back to the list as it was left (only ever a Users address)
  const from = location.state?.from;
  const back = typeof from === 'string' && /^\/admin\/users(\?|$)/.test(from) ? from : '/admin/users';
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState(null);

  useEffect(() => {
    let ignore = false;
    setData(null);
    fetchUser(memberId)
      .then((res) => { if (!ignore) { setData(res); setError(null); } })
      .catch((err) => { if (!ignore) setError(err.message || 'We could not load this person.'); });
    return () => { ignore = true; };
  }, [memberId]);

  const backLink = (
    <Link to={back} className="inline-flex items-center gap-1 rounded hover:text-slate-200 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">
      <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" /> Users
    </Link>
  );

  if (!data) {
    return (
      <div className="w-full animate-fade-in">
        <PageHeader compact context={backLink} title="Person" />
        <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-4 pb-8">
          {error ? <Alert type="error">{error}</Alert> : <div className="py-16 flex justify-center"><Spinner size="lg" className="text-brand-400" /></div>}
        </div>
      </div>
    );
  }

  const { user, family, people, applications, requests, activity } = data;
  const staff = isStaffRole(user.Role);
  const open = applications.filter((a) => ['Submitted', 'In Review', 'Returned for corrections', 'Approved'].includes(a.Status)).length;
  const approved = applications.reduce((sum, a) => sum + (['Approved', 'Paid'].includes(a.Status) ? a.ApprovedAmount : 0), 0);
  const paid = applications.reduce((sum, a) => sum + a.PaidAmount, 0);
  const stat = (label, value, wide = false) => (
    <div className={`bg-slate-900 px-4 py-3 min-w-0 ${wide ? 'col-span-2 sm:col-span-1' : ''}`}>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-lg font-semibold text-white tabular-nums truncate">{value}</dd>
    </div>
  );

  return (
    <div className="w-full animate-fade-in">
      <PageHeader
        compact
        context={backLink}
        title={user.Name}
        description={user.Email || 'No email'}
        meta={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {staff ? <Badge size="sm" variant={ROLE_TAG[user.Role] || 'default'}>{ROLE_LABELS[user.Role]}</Badge> : <span className="text-slate-300">Family member</span>}
            {user.Designation && <span>{user.Designation}</span>}
            {/* A staff member's own Busy or Away, while it lasts (spec R74) */}
            {staff && <StatusLine status={user} />}
            <span>Joined {formatDate(user.CreatedAt)}</span>
            {user.IsYou && <span className="text-slate-500">This is you</span>}
          </span>
        }
      />

      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-4 pb-8 flex flex-col gap-4">
        {message && <Alert type="success" onDismiss={() => setMessage(null)}>{message}</Alert>}

        {/* At a glance */}
        <dl className="grid grid-cols-2 sm:grid-cols-5 gap-px rounded-xl border border-slate-800 bg-slate-800 overflow-hidden">
          {stat('Family', <Status value={family.Status} />)}
          {stat('People', people.length)}
          {stat('Applications', `${applications.length}${open ? ` · ${open} open` : ''}`)}
          {stat('Approved', money(approved))}
          {stat('Paid', money(paid), true)}
        </dl>

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_22rem] gap-4 items-start">
          <div className="flex flex-col gap-4 min-w-0">
            <DataTable
              id="t-people"
              title="People in the family"
              count={people.length}
              empty="Nobody is listed in this family yet."
              rows={people}
              columns={[
                { key: 'name', label: 'Name', nowrap: true, cell: (p) => p.Name },
                { key: 'relation', label: 'Relation', cell: (p) => relationOf(p, people) },
                { key: 'age', label: 'Age', right: true, cell: (p) => (p.Age === null ? '—' : p.Age) },
                { key: 'work', label: 'Occupation', cell: (p) => p.Occupation || '—' },
                { key: 'study', label: 'Studying', cell: (p) => p.Studying || '—' },
              ]}
            />
          </div>

          <div className="flex flex-col gap-4 min-w-0">
            <PersonDetail
              bare
              person={user}
              isYou={user.IsYou}
              onBack={() => {}}
              onChanged={(updated, text) => { setData((prev) => ({ ...prev, user: { ...prev.user, ...updated } })); setMessage(text); }}
            />
            <section className="rounded-xl glass-panel" aria-labelledby="t-family">
              <h2 id="t-family" className="px-5 pt-4 pb-3 text-base font-semibold text-white">Family</h2>
              <dl className="border-t border-slate-800 divide-y divide-slate-800 text-sm">
                {[
                  ['Family ID', <span key="id" className="font-mono text-xs">{family.FamilyID}</span>],
                  ['Status', <Status key="s" value={family.Status} />],
                  family.RegisteredAt && ['Registered', `${formatDate(family.RegisteredAt)}${family.RegisteredByName ? `, by ${family.RegisteredByName}` : ''}`],
                  family.DecidedAt && ['Decided', `${formatDate(family.DecidedAt)}${family.DecidedByName ? `, by ${family.DecidedByName}` : ''}`],
                  family.Reason && ['Reason', family.Reason],
                ].filter(Boolean).map(([label, value]) => (
                  <div key={label} className="px-5 py-2.5 grid grid-cols-[6.5rem_minmax(0,1fr)] gap-3">
                    <dt className="text-slate-500">{label}</dt>
                    <dd className="text-slate-200 break-words">{value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          </div>
        </div>

        <DataTable
          id="t-apps"
          title="Applications"
          count={applications.length}
          empty="This family has not sent an application."
          rows={applications}
          rowLink={(a) => reviewPath(a.AppID)}
          columns={[
            { key: 'no', label: 'Application', nowrap: true, cell: (a) => <span className="font-mono text-xs">{a.AppUID}</span> },
            { key: 'student', label: 'Student', nowrap: true, cell: (a) => a.ApplicantName },
            { key: 'kind', label: 'Kind', cell: (a) => (a.Category === 'Education Loan' ? 'Loan' : 'Scholarship') },
            { key: 'status', label: 'Status', cell: (a) => statusLabel(a.Status, a.CurrentStep) },
            { key: 'stage', label: 'Stage', cell: (a) => WORKFLOW_STEPS[(a.CurrentStep || 1) - 1] },
            { key: 'asked', label: 'Amount', right: true, cell: (a) => money(a.AmountRequested) },
            { key: 'approved', label: 'Approved', right: true, cell: (a) => (a.ApprovedAmount ? money(a.ApprovedAmount) : '—') },
            { key: 'paid', label: 'Paid', right: true, cell: (a) => (a.PaidAmount ? money(a.PaidAmount) : '—') },
            { key: 'sent', label: 'Sent', right: true, cell: (a) => formatDate(a.SubmittedDate) },
          ]}
        />

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
            <DataTable
              id="t-activity"
              title="Recent activity"
              empty="Nothing recorded yet."
              rows={activity}
              columns={[
                { key: 'what', label: 'What they did', cell: (e) => e.Action },
                { key: 'about', label: 'About', cell: (e) => (e.Target ? <span className="font-mono text-xs">{e.Target}</span> : '—') },
                { key: 'when', label: 'When', right: true, cell: (e) => formatDate(e.At) },
              ]}
            />
            <DataTable
              id="t-requests"
              title="Data requests"
              count={requests.length}
              empty="No requests about this family’s data."
              rows={requests}
              rowLink={() => '/admin/requests'}
              columns={[
                { key: 'kind', label: 'Request', cell: (r) => REQUEST_KIND[r.Kind] || r.Kind },
                { key: 'status', label: 'Status', cell: (r) => r.Status },
                { key: 'sent', label: 'Sent', right: true, cell: (r) => formatDate(r.At) },
              ]}
            />
        </div>
      </div>
    </div>
  );
}
