import { useEffect } from 'react';
import { useStore } from '@nanostores/react';
import { $network, barsOf, startPing, type NetworkQuality } from '../../../lib/ping';
import { useI18n, type TranslationKey } from '../../../lib/i18n';

const QUALITY_KEY: Record<NetworkQuality, TranslationKey> = {
  excellent: 'network.excellent',
  good: 'network.good',
  fair: 'network.fair',
  poor: 'network.poor',
  offline: 'network.offline',
};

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
  const { t } = useI18n();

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
      ? t(QUALITY_KEY[network.quality])
      : network.status === 'reconnecting'
        ? t('network.reconnecting')
        : t('network.offline');
  // Latensi hanya ditampilkan bila perangkat benar-benar menyediakannya
  // (Network Information API). Nilainya estimasi, bukan hasil ping.
  const latencyLabel =
    network.status === 'online' && network.latency !== null
      ? `≈ ${network.latency} ms`
      : network.status === 'offline'
        ? t('network.offline')
        : null;
  const detail =
    network.status === 'online' && network.latency !== null
      ? t('network.label', { status: statusLabel, latency: `≈ ${network.latency} ms` })
      : t('network.labelNoLatency', { status: statusLabel });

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
      {latencyLabel && <span className={`font-mono tabular-nums ${tone}`}>{latencyLabel}</span>}
      {(!compact || network.status === 'offline') && (
        <span className={network.status === 'offline' ? tone : 'text-muted'}>
          <span className={network.status === 'offline' ? '' : 'max-[1100px]:hidden'}>
            {statusLabel}
          </span>
        </span>
      )}
    </span>
  );
}
