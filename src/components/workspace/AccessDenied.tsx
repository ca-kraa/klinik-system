import { ShieldAlert } from 'lucide-react';
import { ROLE_LABEL, type StaffRole } from '../../stores/seed';

interface AccessDeniedProps {
  signedIn: boolean;
  role?: StaffRole;
}

export default function AccessDenied({ signedIn, role }: AccessDeniedProps) {
  return (
    <div className="anim-scale mx-auto flex max-w-[520px] flex-col items-center gap-3 rounded-md border border-border bg-surface p-8 text-center shadow-hairline">
      <span className="flex h-12 w-12 items-center justify-center rounded-sm bg-danger-bg text-danger-ink" aria-hidden="true">
        <ShieldAlert size={22} strokeWidth={1.5} />
      </span>
      <h2 className="text-[17px] font-semibold text-ink">
        {signedIn ? 'Akses dibatasi' : 'Perlu login staf'}
      </h2>
      <p className="max-w-[380px] text-[13px] leading-relaxed text-muted">
        {signedIn && role
          ? `Peran ${ROLE_LABEL[role]} tidak memiliki akses ke halaman ini. Hanya peran yang berwenang yang dapat membuka menu tersebut.`
          : 'Masuk dengan Staff ID yang terdaftar untuk membuka workspace klinik.'}
      </p>
      <a
        href="/staff-portal"
        className="tap mt-2 inline-flex h-10 items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-[13px] font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
      >
        {signedIn ? 'Ganti akun staf' : 'Masuk ke workspace'}
      </a>
    </div>
  );
}
