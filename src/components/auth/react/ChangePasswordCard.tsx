import { useEffect, useState } from 'react';
import { useStore } from '@nanostores/react';
import { ImagePlus, X } from 'lucide-react';
import { useMounted } from '../../workspace/WorkspaceGate';
import { $sessionId, $staff, changePassword } from '../../../stores/clinic';
import { ROLE_HOME } from '../../../stores/seed';
import { safeNextPath } from '../../../lib/safeRedirect';
import { focusFirstInvalid } from '../../../lib/formFocus';
import { api } from '../../../lib/api';
import Skeleton from '../../ui/react/Skeleton';
import Spinner from '../../ui/react/Spinner';
import AvatarCropModal from '../../ui/react/AvatarCropModal';

const inputClass =
  'h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg';

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const ALLOWED_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

export default function ChangePasswordCard() {
  const staff = useStore($staff);
  const sessionId = useStore($sessionId);
  const mounted = useMounted();
  const me = mounted ? staff.find((member) => member.id === sessionId) ?? null : null;

  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [uploadedUrl, setUploadedUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadDone, setUploadDone] = useState(false);
  const [removeExistingPhoto, setRemoveExistingPhoto] = useState(false);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [invalidField, setInvalidField] = useState<
    'name' | 'password' | 'confirm' | 'photo' | null
  >(null);
  const [busy, setBusy] = useState(false);

  const nextHref = (): string | null =>
    safeNextPath(new URLSearchParams(window.location.search).get('next'));

  useEffect(() => {
    if (!mounted || sessionId) return;
    const next = nextHref();
    window.location.replace(`/staff-portal${next ? `?next=${encodeURIComponent(next)}` : ''}`);
  }, [mounted, sessionId]);

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  if (!mounted || !me) {
    return (
      <div className="w-full max-w-[460px] rounded-md border border-border bg-surface p-5 shadow-hairline sm:p-8">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="mt-3 h-9 w-full" />
        <Skeleton className="mt-3 h-9 w-full" />
      </div>
    );
  }

  const existingAvatar = removeExistingPhoto ? '' : uploadedUrl ?? me.avatarUrl ?? '';
  const shownAvatar = previewUrl || existingAvatar;

  const pickPhoto = (file: File | null) => {
    if (!file) return;
    if (!ALLOWED_PHOTO_TYPES.includes(file.type.toLowerCase())) {
      setError('Format foto harus JPG, PNG, WEBP, atau HEIC.');
      setInvalidField('photo');
      focusFirstInvalid();
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setError('Ukuran foto maksimal 5 MB.');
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
        setError(deleted.message ?? 'Foto gagal dihapus dari penyimpanan.');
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
    if (uploading) return;
    const trimmedName = name.trim();
    if (trimmedName.length < 3) {
      setError('Nama lengkap minimal 3 karakter.');
      setInvalidField('name');
      focusFirstInvalid();
      return;
    }
    if (password.length < 6) {
      setError('Password baru minimal 6 karakter.');
      setInvalidField('password');
      focusFirstInvalid();
      return;
    }
    if (password !== confirm) {
      setError('Ulangi password baru dengan tepat.');
      setInvalidField('confirm');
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
    const result = await changePassword(password, { name: trimmedName, avatarUrl });
    if (!result.ok) {
      setBusy(false);
      setError(result.message ?? 'Password gagal disimpan.');
      return;
    }
    window.location.href = nextHref() ?? result.home ?? ROLE_HOME[me.role];
  };

  return (
    <div className="anim-scale w-full max-w-[460px] rounded-md border border-border bg-surface p-5 shadow-hairline sm:p-8">
      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
        Keamanan akun
      </p>
      <h1 className="mt-1.5 text-[22px] font-semibold leading-tight text-ink">
        Lengkapi akun & ganti password
      </h1>
      <p className="mt-2 text-[13px] leading-relaxed text-muted">
        Staff ID <span className="font-mono text-ink">{me.id}</span> masih memakai password awal.
        Isi nama lengkap, buat password baru, dan tambahkan foto profil bila diinginkan.
      </p>

      <form onSubmit={submit} className="mt-6 space-y-4">
        <div className="rounded-sm border border-border bg-surface-alt p-3" data-invalid={invalidField === 'photo' || undefined}>
          {uploading && (
            <div className="mb-2" role="status" aria-live="polite">
              <p className="flex items-center gap-1.5 text-[11px] font-medium text-muted">
                <Spinner className="h-3 w-3" /> Mengunggah...
              </p>
              <div className="mt-1 h-1 overflow-hidden rounded-full bg-border">
                <span className="upload-scan block h-full w-1/2 rounded-full bg-brand" />
              </div>
            </div>
          )}
          {uploadDone && !uploading && (
            <p role="status" className="mb-2 flex items-center gap-1 text-[11px] font-medium text-ok-ink">
              ✓ Terunggah
            </p>
          )}
          <div className="flex items-center gap-3">
            {shownAvatar ? (
              <img
                src={shownAvatar}
                alt="Pratinjau foto profil"
                className="h-14 w-14 shrink-0 rounded-sm border border-border object-cover"
              />
            ) : (
              <span
                className="flex h-14 w-14 shrink-0 items-center justify-center rounded-sm border border-border bg-surface text-[11px] font-medium text-muted"
                aria-hidden="true"
              >
                Foto
              </span>
            )}
            <div className="min-w-0 flex-1">
              <span className="mb-1 block text-[12px] font-medium text-ink">
                Foto profil <span className="font-normal text-muted">(opsional)</span>
              </span>
              <label
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand focus-within:ring-2 focus-within:ring-brand"
                data-invalid={invalidField === 'photo' || undefined}
              >
                <ImagePlus size={13} strokeWidth={1.8} aria-hidden="true" />
                {uploading ? 'Mengunggah...' : shownAvatar ? 'Ganti foto' : 'Pilih foto'}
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
                  Hapus
                </button>
              )}
            </div>
          </div>
        </div>

        <label className="block">
          <span className="mb-1.5 block text-[13px] font-medium text-ink">Nama lengkap</span>
          <input
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setError('');
              setInvalidField(null);
            }}
            type="text"
            placeholder="Masukkan nama lengkap Anda"
            autoComplete="name"
            aria-invalid={invalidField === 'name'}
            className={inputClass}
          />
          {invalidField === 'name' && error && (
            <span role="alert" className="mt-1 block text-[11px] text-danger-ink">
              {error}
            </span>
          )}
        </label>

        <label className="block">
          <span className="mb-1.5 block text-[13px] font-medium text-ink">Password baru</span>
          <input
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              setError('');
              setInvalidField(null);
            }}
            type="password"
            placeholder="Minimal 6 karakter"
            autoComplete="new-password"
            aria-invalid={invalidField === 'password'}
            className={inputClass}
          />
          {invalidField === 'password' && error && (
            <span role="alert" className="mt-1 block text-[11px] text-danger-ink">
              {error}
            </span>
          )}
        </label>

        <label className="block">
          <span className="mb-1.5 block text-[13px] font-medium text-ink">Ulangi password baru</span>
          <input
            value={confirm}
            onChange={(event) => {
              setConfirm(event.target.value);
              setError('');
              setInvalidField(null);
            }}
            type="password"
            placeholder="Ketik ulang password baru"
            autoComplete="new-password"
            aria-invalid={invalidField === 'confirm'}
            className={inputClass}
          />
          {invalidField === 'confirm' && error && (
            <span role="alert" className="mt-1 block text-[11px] text-danger-ink">
              {error}
            </span>
          )}
        </label>

        {error && !invalidField && (
          <p role="alert" className="rounded-sm bg-danger-bg px-3 py-2 text-[12px] text-danger-ink">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={busy || uploading}
          aria-busy={busy}
          className="tap flex h-10 w-full items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy && <Spinner />}
          {busy ? 'Menyimpan…' : 'Simpan & lanjutkan'}
        </button>
      </form>
      <AvatarCropModal
        file={cropFile}
        busy={uploading}
        onCancel={() => setCropFile(null)}
        onConfirm={(cropped) => void uploadCroppedPhoto(cropped)}
      />
    </div>
  );
}
