import { ArrowLeft, BadgeCheck, IdCard, ShieldCheck, UserRound } from 'lucide-react';
import { ROLE_LABEL, type StaffMember } from '../../stores/seed';

interface Props {
  member: StaffMember;
  backHref: string;
  backLabel: string;
}

/** Kartu detail profil staf read-only berbasis UUID, aman untuk admin/akun sendiri. */
export default function StaffProfileDetail({ member, backHref, backLabel }: Props) {
  const initials = (member.name || member.id)
    .replace(/^dr\.\s*/i, '')
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.charAt(0))
    .join('')
    .toUpperCase();

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <a
        href={backHref}
        className="inline-flex items-center gap-1.5 text-[12px] font-medium text-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-brand"
      >
        <ArrowLeft size={14} strokeWidth={1.8} aria-hidden="true" />
        {backLabel}
      </a>

      <section className="anim-fade-up rounded-md border border-border bg-surface p-5 shadow-hairline sm:p-6">
        <div className="flex flex-wrap items-start gap-4">
          {member.avatarUrl ? (
            <img
              src={member.avatarUrl}
              alt={`Foto ${member.name || member.id}`}
              className="h-20 w-20 shrink-0 rounded-md border border-border object-cover"
            />
          ) : (
            <span
              className="flex h-20 w-20 shrink-0 items-center justify-center rounded-md bg-sand text-[22px] font-semibold text-sand-ink"
              aria-hidden="true"
            >
              {initials || <UserRound size={24} strokeWidth={1.7} />}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
              Detail Profil Staf
            </p>
            <h2 className="mt-1 break-words text-[18px] font-semibold text-ink">
              {member.name?.trim() || 'Nama belum diisi'}
            </h2>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-muted">
              <span>{ROLE_LABEL[member.role]}</span>
              <span
                className={`inline-flex items-center gap-1 rounded-sm px-2 py-0.5 text-[10px] font-medium uppercase tracking-[0.06em] ${
                  member.active ? 'bg-ok-bg text-ok-ink' : 'bg-danger-bg text-danger-ink'
                }`}
              >
                <span className="h-1 w-1 rounded-full bg-current" aria-hidden="true" />
                {member.active ? 'Aktif' : 'Nonaktif'}
              </span>
            </p>
          </div>
        </div>

        <dl className="mt-5 grid gap-3 border-t border-border pt-4 text-[12px] sm:grid-cols-2">
          <div>
            <dt className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
              <IdCard size={12} strokeWidth={1.8} aria-hidden="true" /> Staff ID
            </dt>
            <dd className="mt-1 font-mono text-ink">{member.id}</dd>
          </div>
          <div>
            <dt className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
              <ShieldCheck size={12} strokeWidth={1.8} aria-hidden="true" /> Peran
            </dt>
            <dd className="mt-1 text-ink">{ROLE_LABEL[member.role]}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
              <BadgeCheck size={12} strokeWidth={1.8} aria-hidden="true" /> UUID Profil
            </dt>
            <dd className="mt-1 break-all font-mono text-[11px] text-ink">{member.uuid ?? '—'}</dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
