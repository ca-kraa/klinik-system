import { useEffect } from 'react';
import { ShieldAlert } from 'lucide-react';
import { ROLE_LABEL, type StaffRole } from '../../stores/seed';
import Skeleton, { SkeletonScreen } from '../ui/react/Skeleton';
import { loginHref } from './WorkspaceGate';

interface AccessDeniedProps {
  signedIn: boolean;
  role?: StaffRole;
}

export default function AccessDenied({ signedIn, role }: AccessDeniedProps) {
  useEffect(() => {
    if (!signedIn) window.location.replace(loginHref());
  }, [signedIn]);

  if (!signedIn) {
    return (
      <SkeletonScreen label="Mengalihkan ke halaman login…">
        <div className="mx-auto max-w-[520px] rounded-md border border-border bg-surface p-8 shadow-hairline">
          <Skeleton className="h-12 w-12" />
          <Skeleton className="mt-4 h-5 w-40" />
          <Skeleton className="mt-2 h-3 w-full" />
          <Skeleton className="mt-1 h-3 w-3/4" />
          <Skeleton className="mt-5 h-10 w-40" />
        </div>
      </SkeletonScreen>
    );
  }

  return (
    <div className="anim-scale mx-auto flex max-w-[520px] flex-col items-center gap-3 rounded-md border border-border bg-surface p-8 text-center shadow-hairline">
      <span className="flex h-12 w-12 items-center justify-center rounded-sm bg-danger-bg text-danger-ink" aria-hidden="true">
        <ShieldAlert size={22} strokeWidth={1.5} />
      </span>
      <h2 className="text-[17px] font-semibold text-ink">Akses dibatasi</h2>
      <p className="max-w-[380px] text-[13px] leading-relaxed text-muted">
        {role
          ? `Peran ${ROLE_LABEL[role]} tidak memiliki akses ke halaman ini. Hanya peran yang berwenang yang dapat membuka menu tersebut.`
          : 'Akun staf ini tidak memiliki akses ke halaman tersebut.'}
      </p>
      <a
        href="/staff-portal"
        className="tap mt-2 inline-flex h-10 items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-[13px] font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
      >
        Ganti akun staf
      </a>
    </div>
  );
}
