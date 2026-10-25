// src/components/common/ServerStatusBadge.jsx

import { useServerStatus } from '../../hooks/useServerStatus';
import { Wifi, WifiOff } from 'lucide-react';

export function ServerStatusBadge({ className = '' }) {
  const { isOnline } = useServerStatus(15000);

  return (
    <div
      className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
        isOnline
          ? 'bg-emerald-950/40 text-emerald-300 border-emerald-800/50'
          : 'bg-amber-950/50 text-amber-300 border-amber-800/60'
      } ${className}`}
      title={isOnline ? 'Backend API connected (Port 3000)' : 'Backend API offline — run `npm run dev` in backend'}
    >
      <span className="relative flex h-2 w-2">
        {isOnline && (
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
        )}
        <span
          className={`relative inline-flex rounded-full h-2 w-2 ${
            isOnline ? 'bg-emerald-500' : 'bg-amber-500'
          }`}
        ></span>
      </span>

      {isOnline ? (
        <span className="flex items-center gap-1">
          <Wifi className="w-3 h-3 text-emerald-400" />
          <span>Server Connected</span>
        </span>
      ) : (
        <span className="flex items-center gap-1">
          <WifiOff className="w-3 h-3 text-amber-400" />
          <span>Server Offline</span>
        </span>
      )}
    </div>
  );
}
