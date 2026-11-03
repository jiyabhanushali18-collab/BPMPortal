// src/components/common/ServerStatusBadge.jsx

import { useServerStatus } from '../../hooks/useServerStatus';
import { Wifi, WifiOff } from 'lucide-react';

export function ServerStatusBadge({ onInk = false, className = '' }) {
  const { isOnline } = useServerStatus(15000);
  // On the ink band, read the raw ramps so the dot stays bright in light mode too
  const dot = isOnline
    ? (onInk ? 'bg-[rgb(var(--success-400))]' : 'bg-success-500')
    : (onInk ? 'bg-[rgb(var(--warning-400))]' : 'bg-warning-500');
  const iconTone = onInk ? '' : isOnline ? 'text-success-400' : 'text-warning-400';

  return (
    <div
      className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
        onInk
          ? 'bg-on-brand/10 text-ink-50 border-on-brand/20'
          : isOnline
            ? 'bg-success-950/40 text-success-300 border-success-800/50'
            : 'bg-warning-950/50 text-warning-300 border-warning-800/60'
      } ${className}`}
      title={isOnline ? 'Backend API connected (Port 3000)' : 'Backend API offline — run `npm run dev` in backend'}
    >
      <span className="relative flex h-2 w-2">
        {isOnline && (
          <span className={`animate-ping absolute inline-flex h-full w-full rounded-full ${dot} opacity-75`}></span>
        )}
        <span
          className={`relative inline-flex rounded-full h-2 w-2 ${dot}`}
        ></span>
      </span>

      {isOnline ? (
        <span className="flex items-center gap-1">
          <Wifi className={`w-3 h-3 ${iconTone}`} />
          <span>Server Connected</span>
        </span>
      ) : (
        <span className="flex items-center gap-1">
          <WifiOff className={`w-3 h-3 ${iconTone}`} />
          <span>Server Offline</span>
        </span>
      )}
    </div>
  );
}
