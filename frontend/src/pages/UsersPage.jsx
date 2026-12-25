import { i18nT, useTr } from "../i18n";
// src/pages/UsersPage.jsx — Admin → Users: everyone with an account, as one list for the Administrator to look over.
// Who they are, their role, their family and where it stands, how many people and applications the family has, and
// when the account was made. No income, phone, address or documents. Searched, filtered and paged on the server; what
// is shown lives in the page address. A row opens the person's own page (UserDetailPage), with their role and tables.

import { useEffect, useRef, useState, useCallback } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ChevronRight, Search } from 'lucide-react';
import { fetchUsers } from '../services/staffService';
import { PageHeader } from '../components/layout/PageHeader';
import { Badge } from '../components/common/Badge';
import { Alert } from '../components/common/Alert';
import { Spinner } from '../components/common/Spinner';
import { Button } from '../components/common/Button';
import { SelectBox } from '../components/common/FormControls';
import { SortHeader } from '../components/common/SortHeader';
import { Pager } from './ActivityLogPage';
import { getInitials } from '../utils/family';
import { fieldCls } from '../utils/formFields';
import { formatDate } from '../utils/applications';
import { ROLE_LABELS, STAFF_ROLES, HELPER_ROLE, isStaffRole } from '../utils/roles';
import { TAB_PATHS } from '../utils/routes';
const SIZES = [10, 25];
// The same colours as Admin → People
const ROLE_TAG = {
  Admin: 'admin',
  Verifier: 'default',
  Committee: 'brand',
  'Education Committee Member': 'brand',
  'Account Committee Member': 'brand',
  Trustee: 'approver',
  'Education Trustee': 'approver',
  'Account Trustee': 'approver'
};
const isStaff = isStaffRole;

// Where the family stands, in words and a dot (never the colour alone)
const FAMILY_STATUS = {
  Accepted: {
    label: 'Accepted',
    dot: 'bg-success-500'
  },
  Pending: {
    label: 'Waiting to be accepted',
    dot: 'bg-warning-500'
  },
  'Not accepted': {
    label: 'Not accepted',
    dot: 'bg-danger-500'
  },
  none: {
    label: 'Not registered yet',
    dot: 'bg-slate-600'
  }
};
const COLUMNS = 'lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1.1fr)_minmax(0,1.3fr)_4.5rem_6.5rem_6.5rem_1rem]';
function Status({
  value
}) {
  const tr = useTr();
  const s = FAMILY_STATUS[value] || FAMILY_STATUS.none;
  return <span className="inline-flex items-center gap-1.5 text-xs text-slate-400 whitespace-nowrap">
      <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} aria-hidden="true" />{tr(s.label)}
    </span>;
}
function RoleCell({
  user
}) {
  const tr = useTr();
  if (!isStaff(user.Role)) return <span className="text-sm text-slate-400">{tr("Family member")}</span>;
  return <span className="min-w-0">
      <Badge size="sm" variant={ROLE_TAG[user.Role] || 'default'}>{tr(ROLE_LABELS[user.Role])}</Badge>
      {user.Designation && <span className="block mt-0.5 text-xs text-slate-500 truncate" title={user.Designation}>{user.Designation}</span>}
    </span>;
}
const appsText = u => u.Applications === 0 ? 'None' : `${u.Applications}${u.OpenApplications > 0 ? ` · ${u.OpenApplications} open` : ''}`;
export function UsersPage() {
  const tr = useTr();
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const filters = {
    q: params.get('q') || '',
    role: params.get('role') || '',
    status: params.get('status') || '',
    sort: params.get('sort') || 'newest'
  };
  const limit = SIZES.includes(Number(params.get('limit'))) ? Number(params.get('limit')) : SIZES[0];
  const page = Math.max(1, parseInt(params.get('page'), 10) || 1);
  const [search, setSearch] = useState(filters.q);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const top = useRef(null);

  // Change the address; anything but the page itself goes back to page 1
  const update = useCallback((changes, {
    replace = false
  } = {}) => {
    setParams(prev => {
      const next = new URLSearchParams(prev);
      Object.entries(changes).forEach(([k, v]) => v ? next.set(k, String(v)) : next.delete(k));
      if (!('page' in changes) || next.get('page') === '1') next.delete('page');
      return next;
    }, {
      replace
    });
  }, [setParams]);

  // The typed search reaches the address after a short pause, so the list does not reload on every letter
  useEffect(() => {
    const t = setTimeout(() => {
      if (search.trim() !== filters.q) update({
        q: search.trim()
      }, {
        replace: true
      });
    }, 300);
    return () => clearTimeout(t);
  }, [search, filters.q, update]);
  const query = params.toString();
  useEffect(() => {
    let ignore = false;
    setLoading(true);
    fetchUsers({
      ...filters,
      page,
      limit
    }).then(res => {
      if (!ignore) {
        setData(res);
        setError(null);
      }
    }).catch(err => {
      if (!ignore) setError(err.message || 'We could not load the users.');
    }).finally(() => {
      if (!ignore) setLoading(false);
    });
    return () => {
      ignore = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the address holds every filter
  }, [query]);
  const users = data?.users || [];
  const total = data?.total || 0;
  const pages = data?.pages || 1;
  const first = total === 0 ? 0 : (page - 1) * limit + 1;
  const last = Math.min(total, (page - 1) * limit + users.length);
  const filtered = Boolean(filters.q || filters.role || filters.status);
  const go = n => {
    update({
      page: n
    });
    top.current?.scrollIntoView({
      block: 'start',
      behavior: 'smooth'
    });
  };
  // A row opens the person in Admin → People, where a role is changed or they are signed out
  // A row opens the person's own page; Back returns to this list as it was left
  const open = u => navigate(`/admin/users/${u.MemberID}`, {
    state: {
      from: location.pathname + location.search
    }
  });
  const selectCls = `${fieldCls} !h-9 w-full text-sm cursor-pointer`;
  return <div className="w-full animate-fade-in">
      <PageHeader compact context={<Link to={TAB_PATHS.admin} className="inline-flex items-center gap-1 rounded hover:text-slate-200 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">
            <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />{" "}{tr("Admin")}{" "}</Link>} title={tr("Users")} description={tr("Everyone with an account, with their role, family and applications. Open a person for the details.")} />

      <div ref={top} className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-10 flex flex-col gap-4 scroll-mt-4">
        {error && <Alert type="error">{tr(error)}</Alert>}

        <section className="rounded-xl glass-panel overflow-hidden" aria-labelledby="users-title" aria-busy={loading}>
          <h2 id="users-title" className="sr-only">{tr("Users")}</h2>
          {/* Search, then what to narrow by and, on a phone, the order */}
          <div className="px-4 sm:px-5 py-3 border-b border-slate-800 flex flex-col lg:flex-row gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" aria-hidden="true" />
              <label htmlFor="users-search" className="sr-only">{tr("Search users")}</label>
              <input id="users-search" type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder={tr("Name, email or family ID")} autoComplete="off" className={`${fieldCls} !h-9 pl-9`} />
            </div>
            <div className="grid grid-cols-2 sm:flex gap-2">
              <label htmlFor="users-role" className="sr-only">{tr("Role")}</label>
              <SelectBox id="users-role" value={filters.role} onChange={e => update({
              role: e.target.value
            })} className={`${selectCls} lg:!w-44`}>
                <option value="">{tr("Everyone")}</option>
                <option value="family">{tr("Family members")}</option>
                <option value="staff">{tr("All staff")}</option>
                {[...STAFF_ROLES, HELPER_ROLE].map(r => <option key={r} value={r}>{tr(ROLE_LABELS[r])}</option>)}
              </SelectBox>
              <label htmlFor="users-status" className="sr-only">{tr("Family status")}</label>
              <SelectBox id="users-status" value={filters.status} onChange={e => update({
              status: e.target.value
            })} className={`${selectCls} lg:!w-52`}>
                <option value="">{tr("Any status")}</option>
                <option value="Accepted">{tr("Accepted")}</option>
                <option value="Pending">{tr("Waiting to be accepted")}</option>
                <option value="Not accepted">{tr("Not accepted")}</option>
                <option value="none">{tr("Not registered yet")}</option>
              </SelectBox>
              <label htmlFor="users-sort" className="sr-only lg:hidden">{tr("Order")}</label>
              <SelectBox id="users-sort" value={filters.sort} onChange={e => update({
              sort: e.target.value
            })} className={selectCls} wrapperClassName="col-span-2 sm:col-span-1 lg:hidden">
                <option value="newest">{tr("Newest accounts first")}</option>
                <option value="oldest">{tr("Oldest accounts first")}</option>
                <option value="apps">{tr("Most applications first")}</option>
              </SelectBox>
            </div>
          </div>

          {/* Column names, on wide screens; Joined and Applications sort */}
          <div className={`hidden lg:grid ${COLUMNS} gap-4 px-5 py-2.5 border-b border-slate-800 table-head`}>
            <span>{tr("Name")}</span>
            <span>{tr("Role")}</span>
            <span>{tr("Family")}</span>
            <span className="text-right">{tr("People")}</span>
            <SortHeader label={tr("Applications")} right ids={['apps', 'newest']} words={['most first', 'newest accounts first']} current={filters.sort === 'apps' ? 'apps' : ''} onSort={id => update({
            sort: id === 'newest' ? '' : id
          })} />
            <SortHeader label={tr("Joined")} right ids={['newest', 'oldest']} words={['newest first', 'oldest first']} current={filters.sort} onSort={id => update({
            sort: id === 'newest' ? '' : id
          })} />
            <span />
          </div>

          {!data && loading && <div className="py-12 flex justify-center"><Spinner size="lg" className="text-brand-400" /></div>}
          {data && users.length === 0 && <div className="px-5 py-10 text-center text-sm text-slate-400">
              <p>{filtered ? tr("Nobody matches these choices.") : tr("No accounts yet.")}</p>
              {filtered && <Button className="mt-3" size="sm" variant="ghost" onClick={() => {
            setSearch('');
            update({
              q: '',
              role: '',
              status: ''
            });
          }}>{tr("Clear the search and choices")}</Button>}
            </div>}

          {users.length > 0 && <ul className={`divide-y divide-slate-800 transition-opacity duration-150 ${loading ? 'opacity-60' : ''}`}>
              {users.map(u => <li key={u.MemberID} className={`relative group px-4 sm:px-5 py-3 hover:bg-slate-800/40 focus-within:bg-slate-800/40 transition-colors lg:grid ${COLUMNS} lg:gap-4 lg:items-center`}>
                  {/* Who */}
                  <div className="min-w-0 flex items-center gap-3">
                    <span className="hidden sm:inline-flex avatar w-8 h-8 text-xs" aria-hidden="true">{getInitials(u.Name)}</span>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm font-medium leading-5">
                        <button type="button" onClick={() => open(u)} className="text-left text-white group-hover:text-brand-300 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 after:absolute after:inset-0">
                          {u.Name}
                        </button>
                      </h3>
                      <p className="text-xs text-slate-500 truncate">{u.Email || tr("No email")}</p>
                    </div>
                    <span className="lg:hidden shrink-0"><RoleCell user={u} /></span>
                  </div>
                  <div className="hidden lg:block min-w-0"><RoleCell user={u} /></div>
                  {/* Family */}
                  <div className="mt-1.5 lg:mt-0 min-w-0">
                    <span className="block font-mono text-xs text-slate-300">{u.FamilyID}</span>
                    <Status value={u.FamilyStatus} />
                  </div>
                  <p className="hidden lg:block text-right text-sm text-slate-300 tabular-nums">{u.People}</p>
                  <p className="hidden lg:block text-right text-sm text-slate-300 tabular-nums whitespace-nowrap">{appsText(u)}</p>
                  <p className="hidden lg:block text-right text-sm text-slate-400 tabular-nums whitespace-nowrap">{formatDate(u.CreatedAt)}</p>
                  <ChevronRight className="hidden lg:block w-4 h-4 text-slate-600 group-hover:text-brand-300" aria-hidden="true" />
                  {/* On a phone: the numbers on one quiet line */}
                  <p className="lg:hidden mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-400 tabular-nums">
                    <span>{u.People} {u.People === 1 ? tr("person") : tr("people")}</span>
                    <span>{i18nT("Applications:")}{" "}{appsText(u)}</span>
                    <span>{i18nT("Joined")}{" "}{formatDate(u.CreatedAt)}</span>
                  </p>
                </li>)}
            </ul>}

          {data && total > 0 && <div className="px-4 sm:px-5 py-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-500">
                <span className="tabular-nums">{tr("Showing")}{" "}<span className="text-slate-300">{first.toLocaleString('en-IN')}–{last.toLocaleString('en-IN')}</span>{" "}{tr("of")}{" "}<span className="text-slate-300">{total.toLocaleString('en-IN')}</span>
                </span>
                <label className="inline-flex items-center gap-2 whitespace-nowrap">
                  <span>{tr("Per page")}</span>
                  <SelectBox value={String(limit)} onChange={e => update({
                limit: e.target.value === String(SIZES[0]) ? '' : e.target.value
              })} className={`${fieldCls} !h-8 !w-20 text-xs cursor-pointer`} aria-label={tr("Users per page")}>
                    {SIZES.map(n => <option key={n} value={n}>{n}</option>)}
                  </SelectBox>
                </label>
              </div>
              <Pager page={Math.min(page, pages)} pages={pages} onGo={go} />
            </div>}
        </section>
      </div>
    </div>;
}