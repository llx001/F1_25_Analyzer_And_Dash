import { useEffect, useState } from 'react';

/** Two-step button: the first click arms it for 3 s, the second one does the thing. */
export function ConfirmButton({ label, confirm = 'Sure?', onConfirm, title, disabled, className = '' }: {
  label: string; confirm?: string; onConfirm: () => void; title?: string; disabled?: boolean; className?: string;
}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button className={`btn sm danger ${armed ? 'armed' : ''} ${className}`} disabled={disabled} title={title}
      onClick={() => { if (armed) { setArmed(false); onConfirm(); } else setArmed(true); }}>
      {armed ? confirm : label}
    </button>
  );
}
