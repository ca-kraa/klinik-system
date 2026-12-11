import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { CameraOff, RefreshCw, ScanLine } from 'lucide-react';
import Drawer from '../../ui/react/Drawer';

interface BarcodeResult {
  rawValue: string;
}

interface BarcodeDetectorLike {
  detect(source: HTMLVideoElement): Promise<BarcodeResult[]>;
}

type BarcodeDetectorCtor = new (options?: { formats?: string[] }) => BarcodeDetectorLike;

export const parseQrPayload = (raw: string): string => {
  const match = raw.match(/(?:^|\n)\s*KODE\|([^\n]+)/i);
  return (match?.[1] ?? raw).trim();
};

interface Props {
  open: boolean;
  onClose: () => void;
  onDetected: (raw: string) => void;
}

export default function QrScanDrawer({ open, onClose, onDetected }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const frameRef = useRef<number>(0);
  const detectedRef = useRef(onDetected);
  detectedRef.current = onDetected;

  const [status, setStatus] = useState<'starting' | 'scanning' | 'denied'>('starting');
  const [manual, setManual] = useState('');
  const [facing, setFacing] = useState<'environment' | 'user'>('environment');

  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    const stop = () => {
      window.cancelAnimationFrame(frameRef.current);
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };

    const readFrame = (video: HTMLVideoElement): string | null => {
      if (!video.videoWidth || !video.videoHeight) return null;
      const canvas = canvasRef.current ?? document.createElement('canvas');
      canvasRef.current = canvas;
      const ratio = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
      canvas.width = Math.round(video.videoWidth * ratio);
      canvas.height = Math.round(video.videoHeight * ratio);
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) return null;
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const image = context.getImageData(0, 0, canvas.width, canvas.height);
      return jsQR(image.data, image.width, image.height, { inversionAttempts: 'attemptBoth' })?.data ?? null;
    };

    const start = async () => {
      setStatus('starting');
      setManual('');
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setStatus('denied');
        return;
      }

      const Detector = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
      const detector = Detector ? new Detector({ formats: ['qr_code'] }) : null;
      let lastFrameScan = 0;

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        setStatus('scanning');

        const tick = async () => {
          const current = videoRef.current;
          if (cancelled || !current) return;
          let value: string | undefined;
          try {
            if (detector) {
              value = (await detector.detect(current))[0]?.rawValue;
            } else if (performance.now() - lastFrameScan >= 120) {
              lastFrameScan = performance.now();
              value = readFrame(current) ?? undefined;
            }
          } catch {
          }
          if (value) {
            cancelled = true;
            stop();
            detectedRef.current(value);
            return;
          }
          frameRef.current = window.requestAnimationFrame(() => {
            void tick();
          });
        };
        void tick();
      } catch {
        if (!cancelled) setStatus('denied');
      }
    };

    void start();
    return () => {
      cancelled = true;
      stop();
    };
  }, [open, facing]);

  const submitManual = (event: { preventDefault: () => void }) => {
    event.preventDefault();
    const value = parseQrPayload(manual);
    if (!value) return;
    detectedRef.current(value);
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      eyebrow="Check-in / register"
      title="Pindai QR Tiket"
      widthClass="sm:w-[460px]"
    >
      <div className="space-y-4">
        <p className="text-[12px] leading-relaxed text-muted">
          Arahkan kamera ke QR pada tiket pasien. Data tiket akan langsung diverifikasi ke antrean
          hari ini.
        </p>

        <div className="relative overflow-hidden rounded-md border border-border bg-surface-alt">
          <div className="aspect-[4/3] w-full">
            <video
              ref={videoRef}
              playsInline
              muted
              aria-label="Pratinjau kamera pemindai QR"
              className={`h-full w-full object-cover ${status === 'scanning' ? '' : 'opacity-30'}`}
            />
            <canvas ref={canvasRef} className="hidden" aria-hidden="true" />
          </div>

          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="h-40 w-40 rounded-sm border-2 border-brand/70" aria-hidden="true" />
          </div>

          {status === 'scanning' && (
            <button
              type="button"
              onClick={() => setFacing((current) => (current === 'environment' ? 'user' : 'environment'))}
              aria-label={facing === 'environment' ? 'Ganti ke kamera depan' : 'Ganti ke kamera belakang'}
              title={facing === 'environment' ? 'Ganti ke kamera depan' : 'Ganti ke kamera belakang'}
              className="tap absolute bottom-2 right-2 flex h-11 w-11 items-center justify-center rounded-sm border border-border bg-surface text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand"
            >
              <RefreshCw size={17} strokeWidth={1.8} aria-hidden="true" />
            </button>
          )}

          {status !== 'scanning' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-surface-alt/90 p-5 text-center">
              {status === 'starting' ? (
                <>
                  <ScanLine size={20} strokeWidth={1.7} className="text-muted" aria-hidden="true" />
                  <p className="text-[12px] font-medium text-ink">Menyiapkan kamera…</p>
                </>
              ) : (
                <>
                  <CameraOff size={20} strokeWidth={1.7} className="text-muted" aria-hidden="true" />
                  <p className="text-[12px] font-medium text-ink">Kamera tidak dapat diakses.</p>
                  <p className="max-w-[280px] text-[11px] leading-relaxed text-muted">
                    Izinkan akses kamera lalu buka pemindai kembali, atau masukkan kode tiket secara
                    manual di bawah. Kamera juga butuh koneksi aman (https atau localhost).
                  </p>
                </>
              )}
            </div>
          )}
        </div>

        <form onSubmit={submitManual} className="space-y-2 border-t border-border pt-3">
          <label className="block">
            <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              Input manual
            </span>
            <input
              value={manual}
              onChange={(event) => setManual(event.target.value)}
              placeholder="Kode tiket, mis. DV-001 atau RM-081226-001"
              className="mt-1.5 h-10 w-full rounded-sm border border-border bg-surface px-3 font-mono text-sm tabular-nums text-ink placeholder:text-muted/70 focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
            />
          </label>
          <button
            type="submit"
            disabled={!manual.trim()}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ScanLine size={15} strokeWidth={1.8} aria-hidden="true" />
            Verifikasi kode
          </button>
        </form>

        <p className="rounded-sm border border-border bg-surface-alt p-2.5 text-[10px] leading-relaxed text-muted">
          Pemindaian berjalan sepenuhnya di browser. Integrasi check-in ke backend akan disambungkan
          menyusul.
        </p>
      </div>
    </Drawer>
  );
}
