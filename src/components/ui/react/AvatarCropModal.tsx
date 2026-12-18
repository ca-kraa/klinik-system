import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Crop, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import Modal from './Modal';
import Spinner from './Spinner';
import { useI18n } from '../../../lib/i18n';

interface Props {
  file: File | null;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: (file: File) => void;
}

const PREVIEW_SIZE = 480;
const OUTPUT_SIZE = 512;

/** Modal pangkas foto profil 1:1 sebelum diunggah ke R2 (khusus avatar). */
export default function AvatarCropModal({ file, busy = false, onCancel, onConfirm }: Props) {
  const { t } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [imageUrl, setImageUrl] = useState('');
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (!file) {
      setImage(null);
      setImageUrl('');
      return;
    }
    const url = URL.createObjectURL(file);
    setImageUrl(url);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setError('');
    const next = new Image();
    next.onload = () => setImage(next);
    next.onerror = () => {
      setImage(null);
      setError('Foto gagal dibaca. Gunakan format JPG, PNG, atau WEBP.');
    };
    next.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const maxOffsetOf = (img: HTMLImageElement, size: number, currentZoom: number) => {
    const scale = Math.max(size / img.width, size / img.height) * currentZoom;
    const w = img.width * scale;
    const h = img.height * scale;
    return {
      x: Math.max(0, (w - size) / 2 / size),
      y: Math.max(0, (h - size) / 2 / size),
    };
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    if (!image) return;
    const size = canvas.width;
    const scale = Math.max(size / image.width, size / image.height) * zoom;
    const w = image.width * scale;
    const h = image.height * scale;
    const max = maxOffsetOf(image, size, zoom);
    const cx = Math.max(-max.x, Math.min(max.x, offset.x));
    const cy = Math.max(-max.y, Math.min(max.y, offset.y));
    const x = (size - w) / 2 + cx * size;
    const y = (size - h) / 2 + cy * size;
    context.fillStyle = '#FFFFFF';
    context.fillRect(0, 0, size, size);
    context.drawImage(image, x, y, w, h);
  }, [image, zoom, offset]);

  if (!file) return null;

  const onPointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!image || exporting) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { x: event.clientX, y: event.clientY, ox: offset.x, oy: offset.y };
  };

  const onPointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current || !image) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const max = maxOffsetOf(image, PREVIEW_SIZE, zoom);
    const dx = (event.clientX - dragRef.current.x) / Math.max(1, rect.width);
    const dy = (event.clientY - dragRef.current.y) / Math.max(1, rect.height);
    setOffset({
      x: Math.max(-max.x, Math.min(max.x, dragRef.current.ox + dx)),
      y: Math.max(-max.y, Math.min(max.y, dragRef.current.oy + dy)),
    });
  };

  const onPointerUp = () => {
    dragRef.current = null;
  };

  const confirm = async () => {
    if (!image || exporting || busy) return;
    setExporting(true);
    setError('');
    const canvas = document.createElement('canvas');
    canvas.width = OUTPUT_SIZE;
    canvas.height = OUTPUT_SIZE;
    const context = canvas.getContext('2d');
    if (!context) {
      setError('Kanvas crop tidak tersedia.');
      setExporting(false);
      return;
    }
    const size = OUTPUT_SIZE;
    const scale = Math.max(size / image.width, size / image.height) * zoom;
    const w = image.width * scale;
    const h = image.height * scale;
    const max = maxOffsetOf(image, size, zoom);
    const cx = Math.max(-max.x, Math.min(max.x, offset.x));
    const cy = Math.max(-max.y, Math.min(max.y, offset.y));
    context.fillStyle = '#FFFFFF';
    context.fillRect(0, 0, size, size);
    context.drawImage(image, (size - w) / 2 + cx * size, (size - h) / 2 + cy * size, w, h);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((value) => resolve(value), 'image/webp', 0.9),
    );
    setExporting(false);
    if (!blob) {
      setError('Foto gagal diproses. Coba foto lain.');
      return;
    }
    const baseName = (file.name || 'avatar').replace(/\.[^.]+$/, '');
    onConfirm(new File([blob], `${baseName}.webp`, { type: 'image/webp' }));
  };

  const working = exporting || busy;

  return (
    <Modal
      open
      onClose={onCancel}
      labelledBy="avatar-crop-title"
      closeOnBackdrop={false}
      panelClassName="w-full max-w-[420px] rounded-md border border-border bg-surface p-5 shadow-hairline"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
            <Crop size={12} strokeWidth={1.8} aria-hidden="true" /> Pangkas foto profil
          </p>
          <h2 id="avatar-crop-title" className="mt-0.5 text-[15px] font-semibold text-ink">
            Atur potongan 1:1
          </h2>
        </div>
        <button
          type="button"
          onClick={onCancel}
          disabled={working}
          className="text-[11px] font-medium text-muted hover:text-ink disabled:opacity-50"
        >
          Batal
        </button>
      </div>

      <div className="mt-4 flex justify-center">
        <canvas
          ref={canvasRef}
          width={PREVIEW_SIZE}
          height={PREVIEW_SIZE}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          className="h-[280px] w-[280px] touch-none cursor-grab rounded-md border border-border bg-surface-alt active:cursor-grabbing"
          aria-label={imageUrl ? 'Pratinjau potongan foto profil' : 'Memuat foto'}
        />
      </div>

      <div className="mt-4 flex items-center gap-2">
        <ZoomOut size={14} strokeWidth={1.8} className="shrink-0 text-muted" aria-hidden="true" />
        <input
          type="range"
          min={1}
          max={3}
          step={0.01}
          value={zoom}
          onChange={(event) => {
            const nextZoom = Number(event.target.value);
            setZoom(nextZoom);
            if (image) {
              const max = maxOffsetOf(image, PREVIEW_SIZE, nextZoom);
              setOffset((current) => ({
                x: Math.max(-max.x, Math.min(max.x, current.x)),
                y: Math.max(-max.y, Math.min(max.y, current.y)),
              }));
            }
          }}
          aria-label="Skala foto"
          className="h-1 flex-1 accent-[var(--color-brand)]"
        />
        <ZoomIn size={14} strokeWidth={1.8} className="shrink-0 text-muted" aria-hidden="true" />
        <button
          type="button"
          onClick={() => {
            setZoom(1);
            setOffset({ x: 0, y: 0 });
          }}
          aria-label="Reset potongan"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border border-border text-muted hover:bg-sand hover:text-ink"
        >
          <RotateCcw size={13} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </div>
      <p className="mt-2 text-center text-[11px] text-muted">
        {t('profile.cropHint')}
      </p>
      {error && (
        <p role="alert" className="mt-3 rounded-sm bg-danger-bg px-3 py-2 text-[11px] text-danger-ink">
          {error}
        </p>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={onCancel} disabled={working} className="btn btn-secondary btn-sm">
          Batal
        </button>
        <button
          type="button"
          onClick={() => void confirm()}
          disabled={!image || working}
          className="btn btn-primary btn-sm disabled:opacity-60"
        >
          {working ? <Spinner /> : null}
          {working ? 'Mengunggah…' : 'Pakai Foto'}
        </button>
      </div>
    </Modal>
  );
}
