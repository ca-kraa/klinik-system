import { useEffect } from 'react';
import { useStore } from '@nanostores/react';
import { $sessionId, $staff } from '../../stores/clinic';

const CHANGE_PASSWORD_HREF = '/staff-portal/ganti-password';

/** Mengalihkan staf yang masih memakai password awal atau belum mengisi nama lengkap. */
export default function CredentialGate() {
  const staff = useStore($staff);
  const sessionId = useStore($sessionId);

  useEffect(() => {
    if (!sessionId) return;
    const me = staff.find((member) => member.id === sessionId);
    if (!me) return;
    const needsOnboarding = me.mustChangePassword === true || !String(me.name ?? '').trim();
    if (!needsOnboarding) return;
    const next = `${window.location.pathname}${window.location.search}`;
    window.location.replace(
      `${CHANGE_PASSWORD_HREF}${next.startsWith('/workspace') ? `?next=${encodeURIComponent(next)}` : ''}`,
    );
  }, [staff, sessionId]);

  return null;
}
