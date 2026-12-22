import { useTr } from "../../i18n";
// src/components/common/Spinner.jsx

export function Spinner({
  size = 'md',
  className = ''
}) {
  const tr = useTr();
  const sizeMap = {
    sm: 'w-4 h-4 border-2',
    md: 'w-5 h-5 border-2',
    lg: 'w-8 h-8 border-[3px]',
    xl: 'w-12 h-12 border-4'
  };
  return <div className={`inline-block rounded-full border-solid border-current border-r-transparent animate-spin ${sizeMap[size] || sizeMap.md} ${className}`} role="status" aria-label={tr("Loading")}>
      {/* Typography: use … not ... */}
      <span className="sr-only">{tr("Loading…")}</span>
    </div>;
}