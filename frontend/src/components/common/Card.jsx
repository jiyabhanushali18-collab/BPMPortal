// src/components/common/Card.jsx

export function Card({
  children,
  className = '',
  // `glass` and `glow` are older names, still accepted and ignored: every card is now the same flat surface with a hairline
  glass: _glass, // eslint-disable-line no-unused-vars
  glow: _glow, // eslint-disable-line no-unused-vars
  ...props
}) {
  return (
    <div
      className={`rounded-xl glass-panel ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardHeader({ children, className = '' }) {
  return (
    <div className={`px-5 py-4 border-b border-slate-800 ${className}`}>
      {children}
    </div>
  );
}

export function CardBody({ children, className = '' }) {
  return <div className={`p-5 ${className}`}>{children}</div>;
}
