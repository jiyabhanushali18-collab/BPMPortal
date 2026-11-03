// src/components/layout/Footer.jsx

export function Footer({ className = '' }) {
  const year = new Date().getFullYear();

  return (
    <footer className={`text-center text-xs text-slate-400 select-none ${className}`}>
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 mb-1.5">
        <span>© {year} Shree Bharapar Pragati Mandal</span>
        <span className="text-slate-700">•</span>
        <span>KutumbSeva v4.1</span>
        <span className="text-slate-700">•</span>
        <span className="text-brand-400">Policy 2023-24</span>
      </div>
      <p className="text-[11px] text-slate-400">
        Empowering education, scholarships, welfare loans & community progression.
      </p>
    </footer>
  );
}
