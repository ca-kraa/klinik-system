import { useEffect, useState } from 'react';
import { useStore } from '@nanostores/react';
import { $sessionId, $staff, canAccess } from '../../stores/clinic';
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

export function useWorkspaceAccess(allowedRoles: StaffRole[]): Access {
  const staff = useStore($staff);
  const sessionId = useStore($sessionId);
  const mounted = useMounted();
  const me = staff.find((member) => member.id === sessionId) ?? null;

  return {
    mounted,
    me,
    allowed: mounted && me !== null && canAccess(me.role, allowedRoles),
  };
}

export function SessionCheck() {
  return (
    <div className="anim-fade rounded-md border border-dashed border-border bg-surface px-6 py-10 text-center">
      <p className="font-mono text-[11px] tabular-nums text-muted">Memeriksa sesi staf…</p>
    </div>
  );
}
