import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface QrCodeProps {
  /** Isi QR: data tiket pasien yang dipindai petugas. */
  value: string;
  size?: number;
  label?: string;
}

export default function QrCode({ value, size = 112, label }: QrCodeProps) {
  const [markup, setMarkup] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    QRCode.toString(value, {
      type: 'svg',
      margin: 1,
      width: size,
      errorCorrectionLevel: 'Q',
      color: { dark: '#1F1D1A', light: '#FFFFFF' },
    })
      .then((svg) => {
        if (!cancelled) setMarkup(svg);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [value, size]);

  return (
    <div className="flex flex-col items-center gap-1.5">
      <div
        className="rounded-sm border border-border bg-white p-1.5 text-ink"
        style={{ width: size + 12, height: size + 12 }}
        role="img"
        aria-label={label ?? 'QR tiket'}
      >
        {failed ? (
          <span className="flex h-full w-full items-center justify-center text-center text-[10px] leading-tight text-muted">
            QR gagal dibuat
          </span>
        ) : markup ? (
          <div
            className="h-full w-full [&>svg]:h-full [&>svg]:w-full [&>svg]:[shape-rendering:crispEdges]"
            dangerouslySetInnerHTML={{ __html: markup }}
          />
        ) : (
          <span className="skeleton block h-full w-full rounded-sm" aria-hidden="true" />
        )}
      </div>
      {label && <p className="max-w-[160px] text-center text-[10px] leading-tight text-muted">{label}</p>}
    </div>
  );
}
