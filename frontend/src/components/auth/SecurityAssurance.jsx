// src/components/auth/SecurityAssurance.jsx

import { Lock, Shield, Sparkles } from 'lucide-react';

export function SecurityAssurance({ className = '' }) {
  const items = [
    {
      icon: Lock,
      title: 'OAuth 2.0 Encrypted',
      desc: 'Token-based auth with JWT',
    },
    {
      icon: Shield,
      title: 'Google Protected',
      desc: 'No passwords stored locally',
    },
    {
      icon: Sparkles,
      title: 'Bharapar SETU v4',
      desc: 'Family Welfare Ecosystem',
    },
  ];

  return (
    <div className={`grid grid-cols-1 sm:grid-cols-3 gap-3 ${className}`}>
      {items.map((item, idx) => {
        const Icon = item.icon;
        return (
          <div
            key={idx}
            className="flex items-center gap-3 p-3 rounded-xl bg-slate-900/40 border border-slate-800/60 backdrop-blur-sm"
          >
            <div className="w-8 h-8 rounded-lg bg-brand-900/50 border border-brand-700/50 flex items-center justify-center flex-shrink-0 text-brand-300">
              <Icon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-200 truncate">
                {item.title}
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                {item.desc}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
