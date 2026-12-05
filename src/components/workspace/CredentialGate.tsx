import { useEffect } from 'react';
import { useStore } from '@nanostores/react';
import { $sessionId, $staff } from '../../stores/clinic';

const CHANGE_PASSWORD_HREF = '/staff-portal/ganti-password';

/** Mengalihkan staf yang masih memakai password awal ke halaman ganti password. */
export default function CredentialGate() {
  const staff = useStore($staff);
  const sessionId = useStore($sessionId);

  useEffect(() => {
    if (!sessionId) return;
    const me = staff.find((member) => member.id === sessionId);
    if (me?.mustChangePassword) window.location.replace(CHANGE_PASSWORD_HREF);
  }, [staff, sessionId]);

  return null;
}
