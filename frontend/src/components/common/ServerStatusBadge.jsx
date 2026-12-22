import { useTr } from "../../i18n";
// src/components/common/ServerStatusBadge.jsx — Says so when the portal's server cannot be reached (it can be asleep
// for a minute on the free hosting). Shows nothing while everything works.

import { useServerStatus } from '../../hooks/useServerStatus';
import { WifiOff } from 'lucide-react';
export function ServerStatusBadge({
  className = ''
}) {
  const tr = useTr();
  const {
    isOnline
  } = useServerStatus(15000);
  if (isOnline) return null;
  return <p role="status" className={`inline-flex items-center gap-2 rounded-md border border-warning-800/50 bg-warning-950/40 px-3 py-1.5 text-sm text-warning-300 ${className}`}>
      <WifiOff className="w-4 h-4 flex-shrink-0" strokeWidth={1.75} aria-hidden="true" />{tr("The portal is waking up. Please wait a moment and try again.")}{" "}</p>;
}