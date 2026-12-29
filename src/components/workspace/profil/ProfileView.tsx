import { useEffect, useState } from 'react';
import { useStore } from '@nanostores/react';
import { ImagePlus, Lock, LogIn, UserRound, X } from 'lucide-react';
import ToastHost, { pushToast } from '../../ui/react/Toast';
import PasswordInput from '../../ui/react/PasswordInput';
import Spinner from '../../ui/react/Spinner';
import { SessionCheck, useWorkspaceAccess } from '../WorkspaceGate';
import AccessDenied from '../AccessDenied';
import { $staff, changePassword, updateOwnProfile } from '../../../stores/clinic';
import AvatarCropModal from '../../ui/react/AvatarCropModal';
import StaffProfileDetail from '../StaffProfileDetail';
import { ROLE_LABEL } from '../../../stores/seed';
import { focusFirstInvalid } from '../../../lib/formFocus';
import { api } from '../../../lib/api';
import { useI18n } from '../../../lib/i18n';

const inputClass =
  'h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg disabled:cursor-not-allowed disabled:bg-surface-alt disabled:text-muted';

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const ALLOWED_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

export default function ProfileView() {
  const { mounted, me, allowed } = useWorkspaceAccess([
    'register',
    'dokter',
    'apoteker',
    'superadmin',
  ]);

  const [previewUrl, setPreviewUrl] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadDone, setUploadDone] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [invalidField, setInvalidField] = useState<'password' | 'confirm' | null>(null);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [detailUuid, setDetailUuid] = useState('');
  const staff = useStore($staff);
  const { t } = useI18n();

  useEffect(() => {
    // Route statis: dukung query `?id=<uuid>` dan URL lama `/workspace/profil/<uuid>`
    // (yang di-rewrite Cloudflare Pages ke halaman ini tanpa mengubah path).
    const fromQuery = new URLSearchParams(window.location.search).get('id');
    if (fromQuery) {
      setDetailUuid(fromQuery);
      return;
    }
    const segments = window.location.pathname.split('/').filter(Boolean);
    const index = segments.indexOf('profil');
    const fromPath = index >= 0 ? segments[index + 1] : '';
    if (fromPath) setDetailUuid(decodeURIComponent(fromPath));
  }, []);

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  if (!mounted) return <SessionCheck />;
  if (!me) return <AccessDenied signedIn={false} />;
  if (!allowed) return <AccessDenied signedIn role={me.role} />;

  if (detailUuid) {
    const target = staff.find((member) => member.uuid === detailUuid);
    if (!target || (target.uuid !== me.uuid && me.role !== 'superadmin')) {
      return <AccessDenied signedIn role={me.role} />;
    }
    return (
      <StaffProfileDetail
        member={target}
        backHref="/workspace/profil"
        backLabel="Kembali ke Pengaturan Profil"
      />
    );
  }

  const shownAvatar = previewUrl || me.avatarUrl || '';
  const displayName = me.name?.trim() || me.id;

  const pickPhoto = (file: File | null) => {
    if (!file) return;
    setPhotoError('');
    setUploadDone(false);
    if (!ALLOWED_PHOTO_TYPES.includes(file.type.toLowerCase())) {
      setPhotoError('Format foto harus JPG, PNG, WEBP, atau HEIC.');
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setPhotoError('Ukuran foto maksimal 5 MB.');
      return;
    }
    // Avatar wajib melewati crop 1:1 sebelum diunggah ke R2.
    setCropFile(file);
  };

  const uploadCroppedPhoto = async (cropped: File) => {
    setCropFile(null);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(URL.createObjectURL(cropped));
    setUploading(true);
    const uploaded = await api.uploadAvatar(cropped);
    if (!uploaded.ok) {
      setUploading(false);
      setPhotoError(uploaded.message);
      setPreviewUrl('');
      return;
    }
    const saved = await updateOwnProfile({ avatarUrl: uploaded.url });
    setUploading(false);
    if (!saved.ok) {
      setPhotoError(saved.message ?? 'Foto profil gagal disimpan.');
      setPreviewUrl('');
      return;
    }
    setUploadDone(true);
    pushToast('Foto profil diperbarui.');
  };

  const removePhoto = async () => {
    if (photoBusy || uploading) return;
    setPhotoBusy(true);
    setPhotoError('');
    if (me.avatarUrl) {
      const deleted = await api.deleteMedia(me.avatarUrl);
      if (!deleted.ok) {
        setPhotoBusy(false);
        setPhotoError(deleted.message ?? 'Foto profil gagal dihapus dari penyimpanan.');
        return;
      }
    }
    const saved = await updateOwnProfile({ avatarUrl: '' });
    setPhotoBusy(false);
    if (!saved.ok) {
      setPhotoError(saved.message ?? 'Foto profil gagal dihapus.');
      return;
    }
    setPreviewUrl('');
    setUploadDone(false);
    pushToast('Foto profil dihapus.');
  };

  const submitPassword = async (event: { preventDefault: () => void }) => {
    event.preventDefault();
    setPasswordError('');
    if (password.length < 6) {
      setPasswordError(t('profile.passwordMin'));
      setInvalidField('password');
      focusFirstInvalid();
      return;
    }
    if (password !== confirm) {
      setPasswordError(t('profile.passwordMismatch'));
      setInvalidField('confirm');
      focusFirstInvalid();
      return;
    }
    setPasswordBusy(true);
    const result = await changePassword(password, { name: displayName });
    setPasswordBusy(false);
    if (!result.ok) {
      setPasswordError(result.message ?? t('profile.passwordSaveError'));
      return;
    }
    setPassword('');
    setConfirm('');
    setInvalidField(null);
    pushToast(t('profile.passwordUpdated'));
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="anim-fade-up flex items-start gap-3 rounded-md border border-border bg-surface p-4 shadow-hairline">
        <span
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-sand text-sand-ink"
          aria-hidden="true"
        >
          <UserRound size={16} strokeWidth={1.7} />
        </span>
        <div>
          <h2 className="text-[15px] font-semibold text-ink">{t('profile.title')}</h2>
          <p className="mt-0.5 text-[12px] text-muted">
            {ROLE_LABEL[me.role]} · Staff ID <span className="font-mono text-ink">{me.id}</span>
          </p>
          {me.uuid && (
            <a
              href={`/workspace/profil?id=${encodeURIComponent(me.uuid)}`}
              className="mt-1 inline-flex text-[11px] font-medium text-brand hover:underline"
            >
              {t('profile.viewDetail')}
            </a>
          )}
        </div>
      </div>

      <section className="anim-fade-up anim-delay-1 rounded-md border border-border bg-surface p-4 shadow-hairline">
        <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">{t('profile.photo')}</p>
        {uploading && (
          <div className="mt-3" role="status" aria-live="polite">
            <p className="flex items-center gap-1.5 text-[11px] font-medium text-muted">
              <Spinner className="h-3 w-3" /> {t('profile.uploading')}
            </p>
            <div className="mt-1 h-1 overflow-hidden rounded-full bg-border">
              <span className="upload-scan block h-full w-1/2 rounded-full bg-brand" />
            </div>
          </div>
        )}
        {uploadDone && !uploading && (
          <p role="status" className="mt-3 text-[11px] font-medium text-ok-ink">
            ✓ {t('profile.uploaded')}
          </p>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-3">
          {shownAvatar ? (
            <img
              src={shownAvatar}
              alt={`Foto ${displayName}`}
              className="h-16 w-16 shrink-0 rounded-sm border border-border object-cover"
            />
          ) : (
            <span
              className="flex h-16 w-16 shrink-0 items-center justify-center rounded-sm border border-border bg-surface-alt text-[11px] font-medium text-muted"
              aria-hidden="true"
            >
              Foto
            </span>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <label
                className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand focus-within:ring-2 focus-within:ring-brand ${
                  uploading || photoBusy ? 'pointer-events-none opacity-60' : ''
                }`}
              >
                <ImagePlus size={13} strokeWidth={1.8} aria-hidden="true" />
                {uploading ? t('profile.uploading') : shownAvatar ? t('profile.changePhoto') : t('profile.pickPhoto')}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
                  className="sr-only"
                  disabled={uploading || photoBusy}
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
                  disabled={photoBusy}
                  className="inline-flex h-9 items-center gap-1 rounded-sm px-2 text-[12px] font-medium text-muted hover:text-danger-ink focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-50"
                >
                  {photoBusy ? <Spinner /> : <X size={13} strokeWidth={2} aria-hidden="true" />}
                  {t('profile.removePhoto')}
                </button>
              )}
            </div>
          </div>
        </div>
        {photoError && (
          <p role="alert" className="mt-2 text-[11px] text-danger-ink">
            {photoError}
          </p>
        )}
      </section>

      <section className="anim-fade-up anim-delay-2 rounded-md border border-border bg-surface p-4 shadow-hairline">
        <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">Nama lengkap</p>
        <label className="mt-2 block">
          <span className="mb-1.5 flex items-center gap-1.5 text-[12px] font-medium text-ink">
            <Lock size={12} strokeWidth={1.8} className="text-muted" aria-hidden="true" />
            Nama lengkap
          </span>
          <input
            value={me.name ?? ''}
            readOnly
            disabled
            aria-label="Nama lengkap"
            className={inputClass}
          />
        </label>
        <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
          Nama lengkap hanya dapat diisi satu kali dan tidak dapat diubah.
        </p>
      </section>

      <section className="anim-fade-up anim-delay-2 rounded-md border border-border bg-surface p-4 shadow-hairline">
        <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
          {t('profile.changePassword')}
        </p>
        <form onSubmit={submitPassword} className="mt-3 space-y-3">
          <div className="block">
            <span className="mb-1.5 block text-[12px] font-medium text-ink">
              {t('profile.newPassword')}
            </span>
            <PasswordInput
              value={password}
              onChange={(value) => {
                setPassword(value);
                setPasswordError('');
                setInvalidField(null);
              }}
              placeholder={t('profile.passwordPlaceholder')}
              autoComplete="new-password"
              ariaLabel={t('profile.newPassword')}
              ariaInvalid={invalidField === 'password'}
              className={inputClass}
            />
            {invalidField === 'password' && passwordError && (
              <span role="alert" className="mt-1 block text-[11px] text-danger-ink">
                {passwordError}
              </span>
            )}
          </div>
          <div className="block">
            <span className="mb-1.5 block text-[12px] font-medium text-ink">
              {t('profile.confirmPassword')}
            </span>
            <PasswordInput
              value={confirm}
              onChange={(value) => {
                setConfirm(value);
                setPasswordError('');
                setInvalidField(null);
              }}
              placeholder={t('profile.confirmPlaceholder')}
              autoComplete="new-password"
              ariaLabel={t('profile.confirmPassword')}
              ariaInvalid={invalidField === 'confirm'}
              className={inputClass}
            />
            {invalidField === 'confirm' && passwordError && (
              <span role="alert" className="mt-1 block text-[11px] text-danger-ink">
                {passwordError}
              </span>
            )}
          </div>
          {passwordError && !invalidField && (
            <p role="alert" className="rounded-sm bg-danger-bg px-3 py-2 text-[12px] text-danger-ink">
              {passwordError}
            </p>
          )}
          <button
            type="submit"
            disabled={passwordBusy || password.length === 0}
            aria-busy={passwordBusy}
            className="tap inline-flex h-10 items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            {passwordBusy && <Spinner />}
            {passwordBusy ? t('onboarding.saving') : t('profile.savePassword')}
          </button>
        </form>
      </section>

      <section className="anim-fade-up anim-delay-2 flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-surface p-4 shadow-hairline">
        <div className="flex min-w-0 items-start gap-3">
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-sand text-sand-ink"
            aria-hidden="true"
          >
            <LogIn size={16} strokeWidth={1.7} />
          </span>
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-ink">Log Sesi Login</p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-muted">
              Lihat riwayat masuk dan keluar akun Anda beserta perangkat yang dipakai.
            </p>
          </div>
        </div>
        <a
          href="/workspace/sesi"
          className="tap inline-flex h-9 shrink-0 items-center gap-1.5 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
        >
          Buka log sesi
        </a>
      </section>

      <AvatarCropModal
        file={cropFile}
        busy={uploading}
        onCancel={() => setCropFile(null)}
        onConfirm={(cropped) => void uploadCroppedPhoto(cropped)}
      />
      <ToastHost />
    </div>
  );
}
