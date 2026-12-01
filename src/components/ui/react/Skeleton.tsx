import type { ReactNode } from 'react';

interface SkeletonProps {
  className?: string;
}

/** Quiet placeholder block used while client data (localStorage/URL) is read. */
export default function Skeleton({ className = '' }: SkeletonProps) {
  return <span aria-hidden="true" className={`skeleton block rounded-sm ${className}`} />;
}

export function SkeletonScreen({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="status" aria-live="polite" aria-busy="true">
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}
