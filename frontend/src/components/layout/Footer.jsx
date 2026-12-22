import { useTr } from "../../i18n";
// src/components/layout/Footer.jsx — The sign-in page's last line

import { Link } from 'react-router-dom';
import { NOTICE_PATH } from '../../pages/PrivacyNoticePage';
export function Footer({
  className = ''
}) {
  const tr = useTr();
  const year = new Date().getFullYear();
  return <footer className={`flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs text-slate-500 ${className}`}>
      <span>© {year}{" "}{tr("Shree Bharapar Pragati Mandal")}</span>
      <span className="flex flex-wrap gap-x-4 gap-y-1">
        <span>{tr("Policy 2023–24")}</span>
        <Link to={NOTICE_PATH} className="text-slate-400 hover:text-slate-100 transition-colors duration-150 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">{tr("Privacy notice")}{" "}</Link>
      </span>
    </footer>;
}