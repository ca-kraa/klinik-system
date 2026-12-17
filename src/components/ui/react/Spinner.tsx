interface SpinnerProps {
  className?: string;
  label?: string;
}

/** Indikator loading kecil untuk tombol aksi. */
export default function Spinner({ className = '', label }: SpinnerProps) {
  return (
    <span
      role={label ? 'status' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={`inline-block h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent align-middle ${className}`}
    />
  );
}
