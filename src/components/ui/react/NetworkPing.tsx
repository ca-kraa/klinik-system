import { useEffect } from 'react';
import { useStore } from '@nanostores/react';
import { $network, QUALITY_LABEL, barsOf, startPing } from '../../../lib/ping';

interface Props {
  /** Tampilan ringkas untuk topbar; label kualitas disembunyikan. */
  compact?: boolean;
  /** Varian untuk layar panggilan (latar lebih besar). */
  size?: 'sm' | 'md';
}

/**
 * Indikator latensi jaringan. Ping berjalan di latar belakang lewat startPing()
 * dan tidak menahan render halaman.
 */
export default function NetworkPing({ compact = false, size = 'sm' }: Props) {
  const network = useStore($network);

  useEffect(() => {
    startPing();
  }, []);

  const bars = barsOf(network);
  const tone =
    network.status === 'online'
      ? network.quality === 'poor' || network.quality === 'fair'
        ? 'text-warn-ink'
        : 'text-ok-ink'
      : network.status === 'reconnecting'
        ? 'text-warn-ink'
        : 'text-danger-ink';
  const statusLabel =
    network.status === 'online'
      ? QUALITY_LABEL[network.quality]
      : network.status === 'reconnecting'
        ? 'Menyambung ulang'
        : 'Offline';
  const latencyLabel =
    network.status === 'online' && network.latency !== null
      ? `${network.latency} ms`
      : network.status === 'reconnecting'
        ? '— ms'
        : 'Offline';
  const detail =
    network.status === 'online' && network.latency !== null
      ? `Jaringan: ${statusLabel} (${latencyLabel})`
      : `Jaringan: ${statusLabel}`;

  const barHeights = size === 'md' ? [5, 8, 11, 14] : [4, 6, 9, 12];

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-sm border border-border bg-surface-alt px-2 py-0.5 text-[11px] font-medium ${compact ? '' : 'tabular-nums'}`}
      title={detail}
      role="status"
      aria-live="polite"
      aria-label={detail}
    >
      <span className={`flex items-end gap-[2px] ${tone}`} aria-hidden="true">
        {barHeights.map((height, index) => (
          <span
            key={height}
            style={{ height }}
            className={`w-[3px] rounded-sm ${index < bars ? 'bg-current' : 'bg-border-strong'}`}
          />
        ))}
      </span>
      <span className={`font-mono tabular-nums ${tone}`}>{latencyLabel}</span>
      {!compact && (
        <span className="text-muted">
          <span className="max-[1100px]:hidden">{statusLabel}</span>
        </span>
      )}
    </span>
  );
}
