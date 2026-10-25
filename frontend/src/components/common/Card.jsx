// src/components/common/Card.jsx

export function Card({
  children,
  className = '',
  glass = true,
  glow = false,
  ...props
}) {
  const base = glass ? 'glass-panel' : 'bg-slate-900 border border-slate-800 shadow-xl';
  const glowStyle = glow ? 'shadow-glow' : '';

  return (
    <div
      className={`rounded-2xl transition-all duration-300 ${base} ${glowStyle} ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardHeader({ children, className = '' }) {
  return (
    <div className={`p-6 border-b border-slate-800/80 ${className}`}>
      {children}
    </div>
  );
}

export function CardBody({ children, className = '' }) {
  return <div className={`p-6 ${className}`}>{children}</div>;
}

export function CardFooter({ children, className = '' }) {
  return (
    <div className={`p-6 border-t border-slate-800/80 bg-slate-950/30 rounded-b-2xl ${className}`}>
      {children}
    </div>
  );
}
