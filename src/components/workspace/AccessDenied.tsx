import { useEffect } from 'react';
import { ROLE_HOME, type StaffRole } from '../../stores/seed';
import Skeleton, { SkeletonScreen } from '../ui/react/Skeleton';
import { loginHref } from './WorkspaceGate';

interface AccessDeniedProps {
  signedIn: boolean;
  role?: StaffRole;
}


export default function AccessDenied({ signedIn, role }: AccessDeniedProps) {
  useEffect(() => {
    if (!signedIn) {
      window.location.replace(loginHref());
      return;
    }
    if (role) window.location.replace(ROLE_HOME[role] ?? '/staff-portal');
  }, [signedIn, role]);

  return (
    <SkeletonScreen
      label={signedIn ? 'Mengalihkan ke halaman utama peran…' : 'Mengalihkan ke halaman login…'}
    >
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
