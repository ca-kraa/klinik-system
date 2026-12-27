import { useEffect, useState } from 'react';
import { useStore } from '@nanostores/react';
import { $sessionId, $staff, canAccess } from '../../stores/clinic';
import { ROLE_HOME } from '../../stores/seed';
import Skeleton, { SkeletonScreen } from '../ui/react/Skeleton';
import type { StaffMember, StaffRole } from '../../stores/seed';

export function useMounted(): boolean {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted;
}

interface Access {
  mounted: boolean;
  me: StaffMember | null;
  allowed: boolean;
}

export const loginHref = (): string => {
  const next = `${window.location.pathname}${window.location.search}`;
  if (next === '/' || next.startsWith('/staff-portal')) return '/staff-portal';
  return `/staff-portal?next=${encodeURIComponent(next)}`;
};

export function useWorkspaceAccess(allowedRoles: StaffRole[]): Access {
  const staff = useStore($staff);
  const sessionId = useStore($sessionId);
  const mounted = useMounted();
  const me = staff.find((member) => member.id === sessionId) ?? null;
  const allowed = mounted && me !== null && canAccess(me.role, allowedRoles);
  // Stabilkan dependency useEffect agar tidak re-run setiap render (array literal
  // baru setiap render sebelumnya memicu pengalihan berulang saat boot).
  const rolesKey = allowedRoles.join(',');

  useEffect(() => {
    if (!mounted) return;
    if (!me) {
      window.location.replace(loginHref());
      return;
    }
    // Middleware-style guard: rute yang tidak sesuai peran langsung dialihkan
    // ke halaman utama peran tersebut tanpa menampilkan layar error.
    if (!canAccess(me.role, allowedRoles)) {
      window.location.replace(ROLE_HOME[me.role] ?? '/staff-portal');
    }
  }, [mounted, me, rolesKey]);

  return { mounted, me, allowed };
}

export function SessionCheck() {
  return (
    <SkeletonScreen label="Memeriksa sesi staf…">
      <div className="rounded-md border border-border bg-surface p-5">
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-2">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-5 w-52" />
          </div>
          <Skeleton className="h-8 w-24" />
        </div>
        <div className="mt-5 grid gap-2 sm:grid-cols-3">
          {[0, 1, 2].map((item) => (
            <Skeleton key={item} className="h-16 w-full" />
          ))}
        </div>
      </div>
    </SkeletonScreen>
  );
}
