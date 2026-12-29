import { useEffect, useState } from 'react';
import { useStore } from '@nanostores/react';
import { ImagePlus, LogOut, X } from 'lucide-react';
import { useMounted } from '../../workspace/WorkspaceGate';
import { $sessionId, $staff, changePassword, logout } from '../../../stores/clinic';
import { ROLE_HOME } from '../../../stores/seed';
import { safeNextPath } from '../../../lib/safeRedirect';
import { focusFirstInvalid } from '../../../lib/formFocus';
import { api } from '../../../lib/api';
import { isDesktopApp } from '../../../lib/platform';
import { storeDesktopStoredSession } from '../../../lib/desktopSession';
import { useI18n } from '../../../lib/i18n';
import PasswordInput from '../../ui/react/PasswordInput';
import Skeleton from '../../ui/react/Skeleton';
import Spinner from '../../ui/react/Spinner';
import AvatarCropModal from '../../ui/react/AvatarCropModal';
import ConfirmDialog from '../../ui/react/ConfirmDialog';

const inputClass =
  'h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg';

const errorInputClass = 'border-danger-ink ring-2 ring-danger-bg';

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const ALLOWED_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
const LOGIN_NOTICE_HREF = '/staff-portal?notice=password-updated';

type FieldKey = 'name' | 'username' | 'password' | 'confirm';

const USERNAME_PATTERN = /^[a-z0-9._-]{3,32}$/;

export default function ChangePasswordCard() {
  const { t } = useI18n();
  const staff = useStore($staff);
  const sessionId = useStore($sessionId);
  const mounted = useMounted();
  const me = mounted ? staff.find((member) => member.id === sessionId) ?? null : null;

  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [usernameStatus, setUsernameStatus] = useState<
    'idle' | 'checking' | 'available' | 'taken' | 'invalid' | 'error'
  >('idle');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [touched, setTouched] = useState<Record<FieldKey, boolean>>({
    name: false,
    username: false,
    password: false,
    confirm: false,
  });
  const [previewUrl, setPreviewUrl] = useState('');
  const [uploadedUrl, setUploadedUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadDone, setUploadDone] = useState(false);
  const [removeExistingPhoto, setRemoveExistingPhoto] = useState(false);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [invalidField, setInvalidField] = useState<'name' | 'password' | 'confirm' | 'photo' | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [exitOpen, setExitOpen] = useState(false);

  const nextHref = (): string | null =>
    safeNextPath(new URLSearchParams(window.location.search).get('next'));

  useEffect(() => {
    if (!mounted || sessionId) return;
    const next = nextHref();
    window.location.replace(`/staff-portal${next ? `?next=${encodeURIComponent(next)}` : ''}`);
  }, [mounted, sessionId]);

  useEffect(
    () => () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    },
    [previewUrl],
  );

  useEffect(() => {
    const value = username.trim();
    if (!value) {
      setUsernameStatus('idle');
      return;
    }
    if (!USERNAME_PATTERN.test(value)) {
      setUsernameStatus('invalid');
      return;
    }
    setUsernameStatus('checking');
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void api
        .checkUsername(value, me?.id)
        .then((result) => {
          if (cancelled) return;
          if (result.valid && result.available) setUsernameStatus('available');
          else if (result.valid && !result.available) setUsernameStatus('taken');
          else if (!result.valid && result.message) setUsernameStatus('invalid');
          else setUsernameStatus('error');
        })
        .catch(() => {
          if (!cancelled) setUsernameStatus('error');
        });
    }, 400);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [username, me?.id]);

  if (!mounted || !me) {
    return (
      <div className="w-full max-w-[460px] rounded-md border border-border bg-surface p-5 shadow-hairline sm:p-8">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="mt-3 h-9 w-full" />
        <Skeleton className="mt-3 h-9 w-full" />
      </div>
    );
  }

  const nameValid = name.trim().length >= 3;
  const usernameValid = usernameStatus === 'available';
  const passwordValid = password.length >= 6;
  const confirmValid = confirm.length > 0 && password === confirm;
  const canSubmit = nameValid && usernameValid && passwordValid && confirmValid;
  const fieldErrors: Record<FieldKey, string> = {
    name: nameValid ? '' : t('onboarding.nameRequired'),
    username:
      !username.trim()
        ? t('onboarding.usernameRequired')
        : !USERNAME_PATTERN.test(username.trim())
          ? t('onboarding.usernameInvalid')
          : usernameStatus === 'taken'
            ? t('onboarding.usernameTaken')
            : usernameStatus === 'checking'
              ? ''
              : usernameStatus === 'error'
                ? t('onboarding.usernameInvalid')
                : '',
    password: passwordValid ? '' : t('onboarding.passwordRequired'),
    confirm: !confirm
      ? t('onboarding.confirmRequired')
      : password === confirm
        ? ''
        : t('onboarding.confirmMismatch'),
  };
  const showError = (field: FieldKey): boolean =>
    touched[field] && Boolean(fieldErrors[field]);

  const existingAvatar = removeExistingPhoto ? '' : uploadedUrl ?? me.avatarUrl ?? '';
  const shownAvatar = previewUrl || existingAvatar;

  const pickPhoto = (file: File | null) => {
    if (!file) return;
    if (!ALLOWED_PHOTO_TYPES.includes(file.type.toLowerCase())) {
      setError(t('profile.photoFormatError'));
      setInvalidField('photo');
      focusFirstInvalid();
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setError(t('profile.photoSizeError'));
      setInvalidField('photo');
      focusFirstInvalid();
      return;
    }
    setError('');
    setInvalidField(null);
    setCropFile(file);
  };

  const uploadCroppedPhoto = async (cropped: File) => {
    if (cropFile) setCropFile(null);
    setRemoveExistingPhoto(false);
    setUploadedUrl(null);
    setUploadDone(false);
    setPreviewUrl(URL.createObjectURL(cropped));
    setUploading(true);
    const uploaded = await api.uploadAvatar(cropped);
    setUploading(false);
    if (!uploaded.ok) {
      setError(uploaded.message);
      setInvalidField('photo');
      setPreviewUrl('');
      focusFirstInvalid();
      return;
    }
    setUploadedUrl(uploaded.url);
    setUploadDone(true);
  };

  const removePhoto = async () => {
    if (uploading) return;
    setError('');
    setInvalidField(null);
    const target = uploadedUrl ?? (!removeExistingPhoto ? me.avatarUrl : undefined);
    if (target) {
      const deleted = await api.deleteMedia(target);
      if (!deleted.ok) {
        setError(deleted.message ?? t('profile.photoRemoveError'));
        setInvalidField('photo');
        return;
      }
    }
    setUploadedUrl(null);
    setUploadDone(false);
    setPreviewUrl('');
    setRemoveExistingPhoto(true);
  };

  const submit = async (event: { preventDefault: () => void }) => {
    event.preventDefault();
    if (uploading || busy) return;
    if (!canSubmit) {
      setTouched({ name: true, username: true, password: true, confirm: true });
      focusFirstInvalid();
      return;
    }
    setBusy(true);
    setError('');
    let avatarUrl: string | undefined = undefined;
    if (uploadedUrl) {
      avatarUrl = uploadedUrl;
    } else if (removeExistingPhoto) {
      avatarUrl = '';
    }
    const result = await changePassword(password, {
      name: name.trim(),
      username: username.trim().toLowerCase(),
      avatarUrl,
    });
    if (!result.ok) {
      setBusy(false);
      setError(result.message ?? t('profile.passwordSaveError'));
      return;
    }
    if (result.requireLogin) {
      await logout();
      window.location.replace(LOGIN_NOTICE_HREF);
      return;
    }
    // Token lama dicabut saat password berubah; simpan token desktop baru.
    if (isDesktopApp() && result.desktopToken) {
      await storeDesktopStoredSession(result.desktopToken);
    }
    window.location.href = nextHref() ?? result.home ?? ROLE_HOME[me.role];
  };

  return (
    <div className="anim-scale w-full max-w-[460px] rounded-md border border-border bg-surface p-5 shadow-hairline sm:p-8">
      <div className="flex items-start justify-between gap-3">
        <p className="mt-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
          {t('onboarding.eyebrow')}
        </p>
        <button
          type="button"
          onClick={() => setExitOpen(true)}
          className="tap inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-surface-alt focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
        >
          <LogOut size={14} strokeWidth={1.8} aria-hidden="true" />
          {t('onboarding.exit')}
        </button>
      </div>
      <h1 className="mt-1.5 text-[22px] font-semibold leading-tight text-ink">
        {t('onboarding.title')}
      </h1>
      <p className="mt-2 text-[13px] leading-relaxed text-muted">
        {t('onboarding.lead', { id: me.id })}
      </p>

      <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
        <div
          className="rounded-sm border border-border bg-surface-alt p-3"
          data-invalid={invalidField === 'photo' || undefined}
        >
          {uploading && (
            <div className="mb-2" role="status" aria-live="polite">
              <p className="flex items-center gap-1.5 text-[11px] font-medium text-muted">
                <Spinner className="h-3 w-3" /> {t('profile.uploading')}
              </p>
              <div className="mt-1 h-1 overflow-hidden rounded-full bg-border">
                <span className="upload-scan block h-full w-1/2 rounded-full bg-brand" />
              </div>
            </div>
          )}
          {uploadDone && !uploading && (
            <p role="status" className="mb-2 flex items-center gap-1 text-[11px] font-medium text-ok-ink">
              ✓ {t('profile.uploaded')}
            </p>
          )}
          <div className="flex items-center gap-3">
            {shownAvatar ? (
              <img
                src={shownAvatar}
                alt={t('profile.photoAlt')}
                className="h-14 w-14 shrink-0 rounded-sm border border-border object-cover"
              />
            ) : (
              <span
                className="flex h-14 w-14 shrink-0 items-center justify-center rounded-sm border border-border bg-surface text-[11px] font-medium text-muted"
                aria-hidden="true"
              >
                {t('profile.photoPlaceholder')}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <span className="mb-1 block text-[12px] font-medium text-ink">
                {t('profile.photo')}{' '}
                <span className="font-normal text-muted">{t('profile.photoOptional')}</span>
              </span>
              <label
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand focus-within:ring-2 focus-within:ring-brand"
                data-invalid={invalidField === 'photo' || undefined}
              >
                <ImagePlus size={13} strokeWidth={1.8} aria-hidden="true" />
                {uploading
                  ? t('profile.uploading')
                  : shownAvatar
                    ? t('profile.changePhoto')
                    : t('profile.pickPhoto')}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
                  className="sr-only"
                  disabled={uploading}
                  onChange={(event) => {
                    void pickPhoto(event.target.files?.[0] ?? null);
                    event.target.value = '';
                  }}
                />
              </label>
              {shownAvatar && !uploading && (
                <button
                  type="button"
                  onClick={() => void removePhoto()}
                  className="ml-2 inline-flex h-8 items-center gap-1 rounded-sm px-1.5 text-[11px] font-medium text-muted hover:text-danger-ink focus-visible:ring-2 focus-visible:ring-brand"
                >
                  <X size={12} strokeWidth={2} aria-hidden="true" />
                  {t('profile.remove')}
                </button>
              )}
            </div>
          </div>
        </div>

        <label className="block">
          <span className="mb-1.5 block text-[13px] font-medium text-ink">
            {t('profile.fullName')}
          </span>
          <input
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setError('');
              setInvalidField(null);
            }}
            onBlur={() => setTouched((current) => ({ ...current, name: true }))}
            type="text"
            placeholder={t('profile.namePlaceholder')}
            autoComplete="name"
            aria-invalid={showError('name')}
            className={`${inputClass} ${showError('name') ? errorInputClass : ''}`}
          />
          {showError('name') && (
            <span role="alert" className="mt-1 block text-[11px] text-danger-ink">
              {fieldErrors.name}
            </span>
          )}
        </label>

        <label className="block">
          <span className="mb-1.5 block text-[13px] font-medium text-ink">
            {t('onboarding.username')}
          </span>
          <input
            value={username}
            onChange={(event) => {
              setUsername(event.target.value.toLowerCase());
              setError('');
              setInvalidField(null);
            }}
            onBlur={() => setTouched((current) => ({ ...current, username: true }))}
            type="text"
            autoComplete="username"
            placeholder={t('onboarding.usernamePlaceholder')}
            aria-invalid={showError('username')}
            className={`${inputClass} ${showError('username') ? errorInputClass : ''}`}
          />
          {usernameStatus === 'available' && (
            <span role="status" className="mt-1 block text-[11px] text-ok-ink">
              {t('onboarding.usernameAvailable')}
            </span>
          )}
          {usernameStatus === 'checking' && (
            <span role="status" className="mt-1 block text-[11px] text-muted">
              {t('onboarding.usernameChecking')}
            </span>
          )}
          {usernameStatus === 'taken' && (
            <span role="alert" className="mt-1 block text-[11px] text-danger-ink">
              {t('onboarding.usernameTaken')}
            </span>
          )}
          {(usernameStatus === 'invalid' || usernameStatus === 'error') &&
            (username.trim() || touched.username) && (
              <span role="alert" className="mt-1 block text-[11px] text-danger-ink">
                {t('onboarding.usernameInvalid')}
              </span>
            )}
          {usernameStatus === 'idle' && touched.username && (
            <span role="alert" className="mt-1 block text-[11px] text-danger-ink">
              {t('onboarding.usernameRequired')}
            </span>
          )}
          <span className="mt-1 block text-[10.5px] leading-relaxed text-muted">
            {t('onboarding.usernameHint')}
          </span>
        </label>

        <div className="block">
          <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
            {t('profile.newPassword')}
          </span>
          <PasswordInput
            value={password}
            onChange={(value) => {
              setPassword(value);
              setError('');
              setInvalidField(null);
            }}
            onBlur={() => setTouched((current) => ({ ...current, password: true }))}
            placeholder={t('profile.passwordPlaceholder')}
            autoComplete="new-password"
            ariaLabel={t('profile.newPassword')}
            ariaInvalid={showError('password')}
            className={`${inputClass} ${showError('password') ? errorInputClass : ''}`}
          />
          {showError('password') && (
            <span role="alert" className="mt-1 block text-[11px] text-danger-ink">
              {fieldErrors.password}
            </span>
          )}
        </div>

        <div className="block">
          <span className="mb-1.5 block text-[13px] font-medium text-ink">
            {t('profile.confirmPassword')}
          </span>
          <PasswordInput
            value={confirm}
            onChange={(value) => {
              setConfirm(value);
              setError('');
              setInvalidField(null);
            }}
            onBlur={() => setTouched((current) => ({ ...current, confirm: true }))}
            placeholder={t('profile.confirmPlaceholder')}
            autoComplete="new-password"
            ariaLabel={t('profile.confirmPassword')}
            ariaInvalid={showError('confirm')}
            className={`${inputClass} ${showError('confirm') ? errorInputClass : ''}`}
          />
          {showError('confirm') && (
            <span role="alert" className="mt-1 block text-[11px] text-danger-ink">
              {fieldErrors.confirm}
            </span>
          )}
        </div>

        {error && !invalidField && (
          <p role="alert" className="rounded-sm bg-danger-bg px-3 py-2 text-[12px] text-danger-ink">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={busy || uploading || !canSubmit}
          aria-busy={busy}
          className="tap flex h-10 w-full items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy && <Spinner />}
          {busy ? t('onboarding.saving') : t('onboarding.save')}
        </button>
      </form>
      <AvatarCropModal
        file={cropFile}
        busy={uploading}
        onCancel={() => setCropFile(null)}
        onConfirm={(cropped) => void uploadCroppedPhoto(cropped)}
      />
      <ConfirmDialog
        open={exitOpen}
        title={t('onboarding.exitTitle')}
        body={t('onboarding.exitBody')}
        confirmLabel={t('onboarding.exitConfirm')}
        cancelLabel={t('onboarding.exitCancel')}
        onCancel={() => setExitOpen(false)}
        onConfirm={() => {
          setExitOpen(false);
          void (async () => {
            await logout();
            window.location.replace('/staff-portal');
          })();
        }}
      />
    </div>
  );
}
