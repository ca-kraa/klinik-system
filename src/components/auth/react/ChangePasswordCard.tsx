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
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [removeExistingPhoto, setRemoveExistingPhoto] = useState(false);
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

  useEffect(() => {
    if (!me) return;
    const current = me.name?.trim() ?? '';
    setName(current && current.toLowerCase() !== me.id.toLowerCase() ? current : '');
  }, [me?.id, me?.name]);

  useEffect(() => {
    if (!photoFile) {
      setPreviewUrl('');
      return;
    }
    const url = URL.createObjectURL(photoFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photoFile]);

  if (!mounted || !me) {
    return (
      <div className="w-full max-w-[460px] rounded-md border border-border bg-surface p-8 shadow-hairline">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="mt-3 h-9 w-full" />
        <Skeleton className="mt-3 h-9 w-full" />
      </div>
    );
  }

  const existingAvatar = removeExistingPhoto ? '' : me.avatarUrl || '';
  const shownAvatar = previewUrl || existingAvatar;

  const pickPhoto = (file: File | null) => {
    if (!file) {
      setPhotoFile(null);
      setInvalidField(null);
      return;
    }
    if (!ALLOWED_PHOTO_TYPES.includes(file.type.toLowerCase())) {
      setError('Format foto harus JPG, PNG, WEBP, atau HEIC.');
      setInvalidField('photo');
      setPhotoFile(null);
      focusFirstInvalid();
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setError('Ukuran foto maksimal 5 MB.');
      setInvalidField('photo');
      setPhotoFile(null);
      focusFirstInvalid();
      return;
    }
    setPhotoFile(file);
    setRemoveExistingPhoto(false);
    setError('');
    setInvalidField(null);
  };

  const submit = async (event: { preventDefault: () => void }) => {
    event.preventDefault();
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
    if (photoFile) {
      const uploaded = await api.uploadAvatar(photoFile);
      if (!uploaded.ok) {
        setBusy(false);
        setError(uploaded.message);
        setInvalidField('photo');
        focusFirstInvalid();
        return;
      }
      avatarUrl = uploaded.url;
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
    <div className="anim-scale w-full max-w-[460px] rounded-md border border-border bg-surface p-8 shadow-hairline">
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
        <div className="flex items-center gap-3 rounded-sm border border-border bg-surface-alt p-3">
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
              {photoFile || existingAvatar ? 'Ganti foto' : 'Pilih foto'}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
                className="sr-only"
                onChange={(event) => {
                  pickPhoto(event.target.files?.[0] ?? null);
                  event.target.value = '';
                }}
              />
            </label>
            {(photoFile || existingAvatar) && (
              <button
                type="button"
                onClick={() => {
                  setPhotoFile(null);
                  setRemoveExistingPhoto(true);
                  setInvalidField(null);
                }}
                className="ml-2 inline-flex h-8 items-center gap-1 rounded-sm px-1.5 text-[11px] font-medium text-muted hover:text-danger-ink focus-visible:ring-2 focus-visible:ring-brand"
              >
                <X size={12} strokeWidth={2} aria-hidden="true" />
                Hapus
              </button>
            )}
            <p className="mt-1 text-[10px] leading-relaxed text-muted">
              JPG, PNG, WEBP, atau HEIC · maks. 5 MB · disimpan sebagai WebP.
            </p>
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
            placeholder="Nama lengkap staf"
            autoComplete="name"
            aria-invalid={invalidField === 'name'}
            className={inputClass}
          />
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
        </label>

        {error && (
          <p role="alert" className="rounded-sm bg-danger-bg px-3 py-2 text-[12px] text-danger-ink">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={busy}
          className="tap flex h-10 w-full items-center justify-center rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover disabled:opacity-60"
        >
          {busy ? 'Menyimpan…' : 'Simpan & lanjutkan'}
        </button>
      </form>
    </div>
  );
}
