import { useEffect, useState } from 'react';
import { useStore } from '@nanostores/react';
import { Copy, KeyRound, Pencil, RefreshCw, ShieldCheck, Trash2, UserPlus, Users } from 'lucide-react';
import Drawer from '../../ui/react/Drawer';
import Select from '../../ui/react/Select';
import ToastHost, { pushToast } from '../../ui/react/Toast';
import ConfirmDialog from '../../ui/react/ConfirmDialog';
import AccessDenied from '../AccessDenied';
import { SessionCheck, useWorkspaceAccess } from '../WorkspaceGate';
import RefreshButton from '../../ui/react/RefreshButton';
import Spinner from '../../ui/react/Spinner';
import StaffProfileDetail from '../StaffProfileDetail';
import {
  $sessionId,
  $staff,
  addStaff,
  deleteStaff,
  generateStaffId,
  resetStaffPassword,
  setStaffUsername,
  toggleStaffActive,
} from '../../../stores/clinic';
import type { StaffMember, StaffRole } from '../../../stores/seed';
import { useI18n, type TranslationKey } from '../../../lib/i18n';
import { focusFirstInvalid } from '../../../lib/formFocus';
import {
  api,
  createApiKey,
  listApiKeys,
  revokeApiKey,
  type ApiKeyMeta,
} from '../../../lib/api';

const ROLES: StaffRole[] = ['register', 'dokter', 'apoteker', 'terapis', 'superadmin'];

const ACCESS_MATRIX: { role: StaffRole; menus: TranslationKey }[] = [
  { role: 'register', menus: 'staff.menusRegister' },
  { role: 'dokter', menus: 'staff.menusDokter' },
  { role: 'apoteker', menus: 'staff.menusApoteker' },
  { role: 'terapis', menus: 'staff.menusTerapis' },
  { role: 'superadmin', menus: 'staff.menusSuperadmin' },
];

const inputClass =
  'h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg';

const initialsOf = (name: string, fallback = '?') =>
  (name || fallback)
    .replace(/^dr\.\s*/i, '')
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.charAt(0))
    .join('')
    .toUpperCase();

export default function StafView() {
  const staff = useStore($staff);
  const sessionId = useStore($sessionId);
  const me = staff.find((member) => member.id === sessionId) ?? null;

  const [open, setOpen] = useState(false);
  const [staffId, setStaffId] = useState('');
  const [username, setUsername] = useState('');
  const [usernameState, setUsernameState] = useState<'idle' | 'checking' | 'available' | 'taken' | 'invalid'>('idle');
  const [role, setRole] = useState<StaffRole | null>(null);
  const [error, setError] = useState('');
  const [invalidField, setInvalidField] = useState<'role' | null>(null);
  const [submitBusy, setSubmitBusy] = useState(false);
  const [editTarget, setEditTarget] = useState<StaffMember | null>(null);
  const [editUsername, setEditUsername] = useState('');
  const [editUsernameState, setEditUsernameState] = useState<'idle' | 'checking' | 'available' | 'taken' | 'invalid'>('idle');
  const [editError, setEditError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<StaffMember | null>(null);

  const [credentials, setCredentials] = useState<{ id: string; password: string; title: string } | null>(
    null,
  );

  const [apiKeys, setApiKeys] = useState<ApiKeyMeta[]>([]);
  const [keyOpen, setKeyOpen] = useState(false);
  const [keyName, setKeyName] = useState('');
  const [keyBusy, setKeyBusy] = useState(false);
  const [keyError, setKeyError] = useState('');
  const [freshKey, setFreshKey] = useState('');
  const [revokeTarget, setRevokeTarget] = useState<ApiKeyMeta | null>(null);

  const { mounted, allowed } = useWorkspaceAccess(['superadmin']);
  const [detailUuid, setDetailUuid] = useState('');
  const { lang, t } = useI18n();
  const localeTag = lang === 'en' ? 'en-GB' : 'id-ID';
  const roleLabel = (value: StaffRole): string =>
    t(
      value === 'register'
        ? 'role.register'
        : value === 'dokter'
          ? 'role.dokter'
          : value === 'apoteker'
            ? 'role.apoteker'
            : value === 'terapis'
              ? 'role.therapist'
              : 'role.superadmin',
    );

  useEffect(() => {
    const segments = window.location.pathname.split('/').filter(Boolean);
    const index = segments.indexOf('staf');
    const fromPath = index >= 0 ? segments[index + 1] : '';
    if (fromPath) setDetailUuid(decodeURIComponent(fromPath));
  }, []);

  useEffect(() => {
    if (!mounted || !allowed) return;
    void listApiKeys().then(setApiKeys);
  }, [mounted, allowed]);

  useEffect(() => {
    const value = username.trim().toLowerCase();
    if (!value) {
      setUsernameState('idle');
      return;
    }
    if (!/^[a-z0-9._-]{3,32}$/.test(value)) {
      setUsernameState('invalid');
      return;
    }
    const localTaken = $staff
      .get()
      .some((member) => String(member.username ?? '').trim().toLowerCase() === value);
    if (localTaken) {
      setUsernameState('taken');
      return;
    }
    setUsernameState('checking');
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const result = await api.checkUsername(value);
      if (cancelled) return;
      if (!result.valid) setUsernameState('invalid');
      else setUsernameState(result.available ? 'available' : 'taken');
    }, 400);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [username, open, staff]);

  useEffect(() => {
    if (!editTarget) return;
    const value = editUsername.trim().toLowerCase();
    if (!value) {
      setEditUsernameState('idle');
      return;
    }
    if (!/^[a-z0-9._-]{3,32}$/.test(value)) {
      setEditUsernameState('invalid');
      return;
    }
    const localTaken = $staff
      .get()
      .some(
        (member) =>
          member.id !== editTarget.id &&
          String(member.username ?? '').trim().toLowerCase() === value,
      );
    if (localTaken) {
      setEditUsernameState('taken');
      return;
    }
    setEditUsernameState('checking');
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const result = await api.checkUsername(value, editTarget.id);
      if (cancelled) return;
      if (!result.valid) setEditUsernameState('invalid');
      else setEditUsernameState(result.available ? 'available' : 'taken');
    }, 400);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [editUsername, editTarget, staff]);

  if (!mounted) return <SessionCheck />;
  if (!me) return <AccessDenied signedIn={false} />;
  if (!allowed) return <AccessDenied signedIn role={me.role} />;

  if (detailUuid) {
    const target = staff.find((member) => member.uuid === detailUuid);
    if (!target) {
      return (
        <div className="mx-auto max-w-2xl space-y-3">
          <a href="/workspace/staf" className="text-[12px] font-medium text-brand hover:underline">
            ← {t('staff.backToManagement')}
          </a>
          <p className="rounded-md border border-border bg-surface p-5 text-[12px] text-muted">
            {t('staff.uuidNotFound')}
          </p>
        </div>
      );
    }
    return (
      <StaffProfileDetail
        member={target}
        backHref="/workspace/staf"
        backLabel={t('staff.backToManagement')}
      />
    );
  }

  const activeCount = staff.filter((member) => member.active).length;

  const submit = async () => {
    if (!role) {
      setError(t('staff.errRole'));
      setInvalidField('role');
      focusFirstInvalid();
      return;
    }
    const cleanUsername = username.trim().toLowerCase();
    if (cleanUsername && !/^[a-z0-9._-]{3,32}$/.test(cleanUsername)) {
      setError(t('staff.usernameInvalid'));
      return;
    }
    if (usernameState === 'taken' || usernameState === 'invalid') {
      setError(t('staff.usernameTaken'));
      return;
    }
    if (submitBusy) return;
    setSubmitBusy(true);
    const result = await addStaff({ id: staffId || undefined, role, username: cleanUsername || undefined });
    setSubmitBusy(false);
    if (!result.ok || !result.id) {
      setError(result.message ?? t('staff.errAddFailed'));
      return;
    }
    pushToast(t('staff.addedToast', { id: result.id }));
    setCredentials({ id: result.id, password: result.id, title: t('staff.credentialsCreatedTitle') });
    setOpen(false);
    setStaffId('');
    setUsername('');
    setUsernameState('idle');
    setRole(null);
    setError('');
    setInvalidField(null);
  };

  const submitKey = async () => {
    if (keyName.trim().length < 3) {
      setKeyError(t('staff.errIntegrationName'));
      focusFirstInvalid();
      return;
    }
    setKeyBusy(true);
    setKeyError('');
    const created = await createApiKey(keyName.trim());
    setKeyBusy(false);
    if (!created) {
      setKeyError(t('staff.errApiKeyFailed'));
      return;
    }
    setFreshKey(created.key);
    setKeyName('');
    setKeyOpen(false);
    setApiKeys(await listApiKeys());
    pushToast(t('staff.apiKeyCreatedToast'));
  };

  const revokeKey = async (item: ApiKeyMeta) => {
    setRevokeTarget(null);
    const ok = await revokeApiKey(item.id);
    if (!ok) {
      pushToast(t('staff.apiKeyRevokeFailed'), 'error');
      return;
    }
    setApiKeys(await listApiKeys());
    pushToast(t('staff.apiKeyRevokedToast', { name: item.name }));
  };

  const copyKey = async () => {
    try {
      await navigator.clipboard.writeText(freshKey);
      pushToast(t('staff.apiKeyCopied'));
    } catch {
      pushToast(t('staff.clipboardBlockedKey'), 'warning');
    }
  };

  const confirmDelete = async () => {
    const target = deleteTarget;
    setDeleteTarget(null);
    if (!target) return;
    const result = await deleteStaff(target.id);
    if (!result.ok) {
      pushToast(result.message ?? t('staff.deleteFailed'), 'error');
      return;
    }
    pushToast(t('staff.deletedToast', { id: target.id }));
  };

  const openReset = async (member: StaffMember) => {
    const result = await resetStaffPassword(member.id);
    if (!result.ok || !result.password) {
      pushToast(result.message ?? t('staff.resetFailed'), 'error');
      return;
    }
    setCredentials({ id: member.id, password: result.password, title: t('staff.resetTitle') });
    pushToast(t('staff.resetToast', { id: member.id }));
  };

  const copyText = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      pushToast(t('staff.copiedToast', { label }));
    } catch {
      pushToast(t('staff.clipboardBlocked'), 'warning');
    }
  };

  const copyCredentials = () => {
    if (!credentials) return;
    void copyText(`Staff ID: ${credentials.id}\nPassword: ${credentials.password}`, 'Staff ID & password');
  };

  return (
    <div className="space-y-4">
      <div className="anim-fade-up flex flex-col gap-3 rounded-md border border-border bg-surface p-4 shadow-hairline sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-sand text-sand-ink" aria-hidden="true">
            <Users size={16} strokeWidth={1.7} />
          </span>
          <div>
            <h2 className="flex items-center gap-1.5 text-[15px] font-semibold text-ink">
              {t('staff.title')}
              <ShieldCheck size={13} strokeWidth={1.8} className="text-brand" aria-hidden="true" />
            </h2>
            <p className="mt-0.5 text-[12px] text-muted">
              {t('staff.subtitle')}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-sm border border-border bg-surface-alt px-2 py-1 font-mono text-[11px] tabular-nums text-muted">
            {activeCount}/{staff.length} {t('staff.active')}
          </span>
          <button
            type="button"
            onClick={() => {
              setStaffId(role ? generateStaffId(role) : '');
              setError('');
              setInvalidField(null);
              setOpen(true);
            }}
            className="tap inline-flex h-9 items-center gap-1.5 rounded-sm border border-brand bg-brand px-3 text-[12px] font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
          >
            <UserPlus size={14} strokeWidth={1.8} aria-hidden="true" />
            {t('staff.add')}
          </button>
        </div>
      </div>

      <section className="anim-fade-up anim-delay-1 overflow-hidden rounded-md border border-border bg-surface shadow-hairline">
        <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2.5">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
            <Users size={12} strokeWidth={1.8} aria-hidden="true" /> {t('staff.list')}
          </p>
          <div className="flex items-center gap-2">
            <RefreshButton />
            <span className="font-mono text-[11px] tabular-nums text-muted">{staff.length} {t('staff.accounts')}</span>
          </div>
        </div>

        <ul>
          {staff.map((member) => (
            <li
              key={member.id}
              className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 transition-colors last:border-b-0 hover:bg-surface-alt"
            >
              <div className="flex min-w-0 items-center gap-3">
                {member.avatarUrl ? (
                  <img
                    src={member.avatarUrl}
                    alt={member.name || member.id}
                    className="h-9 w-9 shrink-0 rounded-full object-cover"
                    onError={(event) => {
                      const image = event.currentTarget;
                      image.style.display = 'none';
                      const fallback = image.nextElementSibling as HTMLElement | null;
                      if (fallback) fallback.style.display = 'flex';
                    }}
                  />
                ) : null}
                <span
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-surface-alt text-[11px] font-semibold text-brand"
                  aria-hidden={Boolean(member.avatarUrl)}
                  style={member.avatarUrl ? { display: 'none' } : undefined}
                >
                  {initialsOf(member.name, member.id)}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-medium text-ink">
                    {member.name?.trim() || (
                      <span className="font-normal italic text-muted">{t('staff.nameEmpty')}</span>
                    )}
                    {member.id === sessionId && (
                      <span className="ml-1.5 rounded-sm bg-sand px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.06em] text-sand-ink">
                        {t('staff.you')}
                      </span>
                    )}
                  </p>
                  <p className="font-mono text-[11px] tabular-nums text-muted">
                    {member.id} · {roleLabel(member.role)}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
                <span
                  className={`inline-flex items-center gap-1 rounded-sm px-2 py-0.5 text-[10px] font-medium uppercase tracking-[0.06em] ${
                    member.active ? 'bg-ok-bg text-ok-ink' : 'bg-danger-bg text-danger-ink'
                  }`}
                >
                  <span className="h-1 w-1 rounded-full bg-current" aria-hidden="true" />
                  {member.active ? t('staff.activeStatus') : t('staff.inactiveStatus')}
                </span>
                {member.uuid && (
                  <a
                    href={`/workspace/staf/${encodeURIComponent(member.uuid)}`}
                    className="tap inline-flex h-7 items-center rounded-sm border border-border bg-surface px-2 text-[10px] font-medium text-ink hover:bg-sand"
                  >
                    {t('staff.detail')}
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setEditTarget(member);
                    setEditUsername(member.username ?? '');
                    setEditUsernameState('idle');
                    setEditError('');
                  }}
                  className="tap inline-flex h-7 items-center gap-1 rounded-sm border border-border bg-surface px-2 text-[10px] font-medium text-ink hover:bg-sand"
                >
                  <Pencil size={10} strokeWidth={1.8} aria-hidden="true" /> {t('staff.editUsername')}
                </button>
                <button
                  type="button"
                  disabled={member.id === sessionId}
                  onClick={() => void openReset(member)}
                  className="tap h-7 rounded-sm border border-border bg-surface px-2 text-[10px] font-medium text-ink hover:bg-sand disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {t('staff.resetPassword')}
                </button>
                <button
                  type="button"
                  disabled={member.id === sessionId}
                  onClick={() => setDeleteTarget(member)}
                  className="tap inline-flex h-7 items-center gap-1 rounded-sm border border-border bg-surface px-2 text-[10px] font-medium text-danger-ink hover:bg-danger-bg disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Trash2 size={10} strokeWidth={1.8} aria-hidden="true" /> {t('staff.delete')}
                </button>
                <button
                  type="button"
                  disabled={member.id === sessionId}
                  onClick={() => {
                    toggleStaffActive(member.id);
                    pushToast(t(member.active ? 'staff.deactivatedToast' : 'staff.activatedToast', { id: member.id }));
                  }}
                  className="tap h-7 rounded-sm border border-border bg-surface px-2 text-[10px] font-medium text-ink hover:bg-sand disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {member.active ? t('staff.deactivate') : t('staff.activate')}
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="anim-fade-up anim-delay-2 rounded-md border border-border bg-surface shadow-hairline">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div className="flex items-start gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-sand text-sand-ink" aria-hidden="true">
              <KeyRound size={15} strokeWidth={1.8} />
            </span>
            <div>
              <p className="text-[13px] font-semibold text-ink">{t('staff.apiKeys')}</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-muted">
                {t('staff.apiKeySectionBody')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setKeyName('');
              setKeyError('');
              setKeyOpen(true);
            }}
            className="tap inline-flex h-9 items-center gap-1.5 rounded-sm border border-brand bg-brand px-3 text-[12px] font-medium text-white hover:bg-brand-hover"
          >
            <KeyRound size={13} strokeWidth={1.8} aria-hidden="true" /> {t('staff.createApiKey')}
          </button>
        </div>

        {freshKey && (
          <div className="border-b border-border bg-warn-bg px-4 py-3">
            <p className="text-[11px] font-semibold text-warn-ink">
              {t('staff.copyKeyNow')}
            </p>
            <div className="mt-2 flex items-center gap-2">
              <code className="min-w-0 flex-1 overflow-x-auto rounded-sm border border-border bg-surface px-2.5 py-2 font-mono text-[11px] text-ink">
                {freshKey}
              </code>
              <button
                type="button"
                onClick={copyKey}
                className="tap inline-flex h-8 shrink-0 items-center gap-1.5 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand"
              >
                <Copy size={12} strokeWidth={1.8} aria-hidden="true" /> {t('staff.copy')}
              </button>
              <button
                type="button"
                onClick={() => setFreshKey('')}
                className="tap h-8 shrink-0 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand"
              >
                {t('common.close')}
              </button>
            </div>
          </div>
        )}

        {apiKeys.length === 0 ? (
          <p className="px-4 py-5 text-center text-[11px] text-muted">{t('staff.apiKeysEmpty')}</p>
        ) : (
          <ul>
            {apiKeys.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 last:border-b-0"
              >
                <div className="min-w-0">
                  <p className="truncate text-[12.5px] font-medium text-ink">{item.name}</p>
                  <p className="font-mono text-[10.5px] tabular-nums text-muted">
                    {item.prefix} · {item.scopes.join(', ')}
                  </p>
                  <p className="mt-0.5 text-[10px] text-muted">
                    {t('staff.createdAt', { date: new Date(item.createdAt).toLocaleDateString(localeTag) })}
                    {item.lastUsedAt
                      ? ` · ${t('staff.lastUsed', { date: new Date(item.lastUsedAt).toLocaleString(localeTag) })}`
                      : ` · ${t('staff.neverUsed')}`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setRevokeTarget(item)}
                  className="tap inline-flex h-7 items-center gap-1 rounded-sm border border-border bg-surface px-2 text-[10px] font-medium text-danger-ink hover:bg-danger-bg"
                >
                  <Trash2 size={11} strokeWidth={1.8} aria-hidden="true" /> {t('staff.revoke')}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="anim-fade-up anim-delay-2 rounded-md border border-border bg-surface p-4 shadow-hairline">
        <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
          <ShieldCheck size={12} strokeWidth={1.8} aria-hidden="true" /> {t('staff.accessMatrix')}
        </p>
        <ul className="mt-2 divide-y divide-border">
          {ACCESS_MATRIX.map((row) => (
            <li key={row.role} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="text-[12px] font-medium text-ink">{roleLabel(row.role)}</span>
              <span className="font-mono text-[10px] tabular-nums text-muted">{t(row.menus)}</span>
            </li>
          ))}
        </ul>
      </section>

      <Drawer
        open={open}
        onClose={() => setOpen(false)}
        eyebrow={t('role.superadmin')}
        title={t('staff.add')}
        footer={
          <button
            type="button"
            onClick={() => void submit()}
            disabled={submitBusy}
            aria-busy={submitBusy}
            className="tap inline-flex h-10 w-full items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitBusy && <Spinner />}
            {submitBusy ? t('staff.saving') : t('staff.saveStaff')}
          </button>
        }
      >
        <div className="space-y-4">
          <div>
            <span className="mb-1.5 block text-[13px] font-medium text-ink">Staff ID</span>
            <div className="flex items-center gap-2">
              <span
                className={`flex h-10 flex-1 items-center rounded-sm border border-border bg-surface-alt px-3 font-mono text-sm uppercase tabular-nums tracking-[0.04em] ${
                  staffId ? 'text-ink' : 'text-muted'
                }`}
              >
                {staffId || t('staff.chooseRoleFirst')}
              </span>
              <button
                type="button"
                disabled={!role}
                onClick={() => {
                  if (role) setStaffId(generateStaffId(role));
                }}
                className="tap inline-flex h-10 shrink-0 items-center gap-1.5 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand disabled:cursor-not-allowed disabled:opacity-40"
              >
                <RefreshCw size={13} strokeWidth={1.8} aria-hidden="true" />
                {t('staff.randomize')}
              </button>
            </div>
            <span className="mt-1 block text-[11px] text-muted">
              {t('staff.staffIdHint')}
            </span>
          </div>

          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium text-ink">{t('staff.username')}</span>
            <input
              value={username}
              onChange={(event) => {
                setUsername(event.target.value.toLowerCase());
                setError('');
              }}
              placeholder={t('staff.usernamePlaceholder')}
              autoComplete="off"
              className={inputClass}
            />
            <span className="mt-1 block text-[11px] text-muted">
              {usernameState === 'checking'
                ? t('staff.usernameChecking')
                : usernameState === 'available'
                  ? t('staff.usernameAvailable')
                  : usernameState === 'taken'
                    ? t('staff.usernameTaken')
                    : usernameState === 'invalid'
                      ? t('staff.usernameInvalid')
                      : t('staff.usernameHint')}
            </span>
          </label>

          <div data-invalid={invalidField === 'role' || undefined}>
            <span className="mb-1.5 block text-[13px] font-medium text-ink">{t('staff.role')}</span>
            <Select
              value={role}
              ariaLabel={t('staff.roleAria')}
              placeholder={t('staff.rolePlaceholder')}
              options={ROLES.map((option) => ({ value: option, label: roleLabel(option) }))}
              onChange={(next) => {
                const nextRole = next as StaffRole;
                setRole(nextRole);
                setStaffId(generateStaffId(nextRole));
                setError('');
                setInvalidField(null);
              }}
            />
            {invalidField === 'role' && error && (
              <p role="alert" className="mt-1 text-[11px] text-danger-ink">
                {error}
              </p>
            )}
          </div>

          {error && invalidField === null && (
            <p className="rounded-sm bg-danger-bg px-3 py-2 text-[12px] text-danger-ink">{error}</p>
          )}

          <p className="text-[11px] leading-relaxed text-muted">
            {t('staff.afterCreateNote', { example: staffId || 'RG-K7M2Q' })}
          </p>
        </div>
      </Drawer>

      <Drawer
        open={keyOpen}
        onClose={() => setKeyOpen(false)}
        eyebrow={t('role.superadmin')}
        title={t('staff.createApiKey')}
        footer={
          <button
            type="button"
            onClick={() => void submitKey()}
            disabled={keyBusy}
            className="tap h-10 w-full rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover disabled:opacity-60"
          >
            {keyBusy ? t('staff.creating') : t('staff.createApiKey')}
          </button>
        }
      >
        <div className="space-y-3">
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium text-ink">{t('staff.integrationName')}</span>
            <input
              value={keyName}
              onChange={(event) => {
                setKeyName(event.target.value);
                setKeyError('');
              }}
              placeholder={t('staff.integrationNamePh')}
              aria-invalid={Boolean(keyError)}
              className={inputClass}
            />
          </label>
          {keyError && (
            <p className="rounded-sm bg-danger-bg px-3 py-2 text-[12px] text-danger-ink">{keyError}</p>
          )}
          <div className="rounded-sm border border-border bg-surface-alt p-3 text-[11px] leading-relaxed text-muted">
            <p className="font-medium text-ink">{t('staff.keyPermissionsTitle')}</p>
            <p className="mt-1 font-mono text-[10.5px] tabular-nums">bookings:read · availability:read</p>
            <p className="mt-2">
              {t('staff.keyPermissionsBody')}
            </p>
          </div>
        </div>
      </Drawer>

      <Drawer
        open={credentials !== null}
        onClose={() => setCredentials(null)}
        eyebrow={t('role.superadmin')}
        title={credentials?.title ?? t('staff.credentialsTitle')}
        footer={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={copyCredentials}
              className="tap inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover"
            >
              <Copy size={14} strokeWidth={1.8} aria-hidden="true" /> {t('staff.copyIdPassword')}
            </button>
            <button
              type="button"
              onClick={() => setCredentials(null)}
              className="tap h-10 rounded-sm border border-border bg-surface px-4 text-sm font-medium text-ink hover:bg-sand"
            >
              {t('common.close')}
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <p className="text-[13px] leading-relaxed text-muted">
            {t('staff.credentialsShareNote')}
          </p>
          {[
            { label: 'Staff ID', value: credentials?.id ?? '' },
            { label: t('staff.passwordLabel'), value: credentials?.password ?? '' },
          ].map((row) => (
            <div key={row.label} className="rounded-sm border border-border bg-surface-alt px-4 py-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                {row.label}
              </p>
              <div className="mt-1 flex items-center gap-2">
                <code className="min-w-0 flex-1 select-all break-all font-mono text-[18px] font-semibold tracking-[0.06em] text-ink">
                  {row.value}
                </code>
                <button
                  type="button"
                  onClick={() => void copyText(row.value, row.label)}
                  aria-label={t('staff.copyAria', { label: row.label })}
                  className="tap inline-flex h-8 shrink-0 items-center gap-1.5 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand"
                >
                  <Copy size={12} strokeWidth={1.8} aria-hidden="true" /> {t('staff.copy')}
                </button>
              </div>
            </div>
          ))}
          <p className="rounded-sm bg-warn-bg px-3 py-2 text-[11px] leading-relaxed text-warn-ink">
            {t('staff.credentialsOnceWarning')}
          </p>
        </div>
      </Drawer>

      <Drawer
        open={editTarget !== null}
        onClose={() => {
          if (editTarget) setEditTarget(null);
          setEditError('');
        }}
        eyebrow={t('staff.editUsername')}
        title={editTarget?.id ?? ''}
        footer={
          <button
            type="button"
            disabled={editUsernameState === 'checking' || editUsernameState === 'invalid' || editUsernameState === 'taken'}
            onClick={() => {
              if (!editTarget) return;
              const clean = editUsername.trim().toLowerCase();
              if (clean && !/^[a-z0-9._-]{3,32}$/.test(clean)) {
                setEditError(t('staff.usernameInvalid'));
                return;
              }
              if (editUsernameState === 'taken') {
                setEditError(t('staff.usernameTaken'));
                return;
              }
              setStaffUsername(editTarget.id, clean);
              setEditTarget(null);
              pushToast(t('staff.usernameSaved'));
            }}
            className="tap inline-flex h-10 w-full items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            {t('staff.saveUsername')}
          </button>
        }
      >
        {editTarget && (
          <div className="space-y-3">
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-medium text-ink">{t('staff.username')}</span>
              <input
                value={editUsername}
                onChange={(event) => {
                  setEditUsername(event.target.value.toLowerCase());
                  setEditError('');
                }}
                placeholder={t('staff.usernamePlaceholder')}
                maxLength={32}
                className={inputClass}
              />
              <span className="mt-1 block text-[11px] text-muted">
                {editUsernameState === 'checking'
                  ? t('staff.usernameChecking')
                  : editUsernameState === 'available'
                    ? t('staff.usernameAvailable')
                    : editUsernameState === 'taken'
                      ? t('staff.usernameTaken')
                      : editUsernameState === 'invalid'
                        ? t('staff.usernameInvalid')
                        : t('staff.usernameHint')}
              </span>
            </label>
            <p className="rounded-sm border border-border bg-surface-alt p-3 text-[11px] leading-relaxed text-muted">
              {t('staff.editUsernameHint')}
            </p>
            {editError && (
              <p role="alert" className="rounded-sm bg-danger-bg px-3 py-2 text-[12px] text-danger-ink">
                {editError}
              </p>
            )}
          </div>
        )}
      </Drawer>

      <ConfirmDialog
        open={deleteTarget !== null}
        title={t('staff.deleteTitle')}
        body={t('staff.deleteBody', {
          name: deleteTarget?.name?.trim() || deleteTarget?.id || '',
          id: deleteTarget?.id ?? '',
        })}
        confirmLabel={t('staff.deleteConfirm')}
        cancelLabel={t('staff.deleteCancel')}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />

      <ConfirmDialog
        open={revokeTarget !== null}
        title="Cabut API key?"
        body={`API key “${revokeTarget?.name ?? ''}” tidak bisa dipakai lagi oleh integrasi mana pun. Tindakan ini tidak dapat diurungkan.`}
        confirmLabel="Ya, Cabut"
        onCancel={() => setRevokeTarget(null)}
        onConfirm={() => {
          if (revokeTarget) void revokeKey(revokeTarget);
        }}
      />

      <ToastHost />
    </div>
  );
}
