export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <span className="brand" aria-label="Work OS">
      <span aria-hidden="true" className="brand-symbol"><i /><i /><i /></span>
      {!compact && <span aria-hidden="true" className="brand-word">Work OS</span>}
    </span>
  );
}
