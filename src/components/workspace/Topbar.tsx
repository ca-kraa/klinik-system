import { useStore } from '@nanostores/react';
import { useState } from 'react';
import { Menu, RefreshCw } from 'lucide-react';
import LangSwitcher from '../ui/react/LangSwitcher';
import { $sidebarOpen } from '../../stores/ui';
import { useI18n, type TranslationKey } from '../../lib/i18n';
import { $lastSyncedAt, $syncStatus, refreshFromServer } from '../../lib/sync';
import { isDesktopApp } from '../../lib/platform';

interface Props {
  title: string;
  subtitle?: string;
}

const TITLE_KEYS: Record<string, TranslationKey> = {
  'Registrasi & Antrean': 'title.register',
  'Layar Antrean': 'title.panggilan',
  'Dokter Utama': 'title.dokter',
  'Data Pasien': 'title.pasien',
  Apoteker: 'title.apoteker',
  'Arsip Foto Resep': 'title.arsipResep',
  'Layanan & Tarif': 'title.layanan',
  'Stok Obat': 'title.stok',
  'Manajemen Staf': 'title.staf',
  'Log Aktivitas': 'title.log',
  Pengaturan: 'title.pengaturan',
  'Pengaturan Profil': 'title.profil',
  'Log Sesi Login': 'title.sesi',
  Pembayaran: 'title.pembayaran',
};

const SUBTITLE_KEYS: Record<string, TranslationKey> = {
  'Meja Registrasi': 'subtitle.register',
  'Workspace · Klinis': 'subtitle.dokter',
  'Workspace · Farmasi': 'subtitle.apoteker',
  'Workspace · Katalog Layanan': 'subtitle.layanan',
  'Workspace · Administrasi': 'subtitle.staf',
  'Workspace · Audit': 'subtitle.log',
  'Workspace · Jam & Hari Buka': 'subtitle.pengaturan',
  'Workspace · Akun saya': 'subtitle.profil',
};


export default function Topbar({ title, subtitle }: Props) {
  const { t } = useI18n();
  const sidebarOpen = useStore($sidebarOpen);
  const syncStatus = useStore($syncStatus);
  const lastSyncAt = useStore($lastSyncedAt);
  const [syncing, setSyncing] = useState(false);
  const handleSync = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      await refreshFromServer();
      $lastSyncedAt.set(Date.now());
    } finally {
      setSyncing(false);
    }
  };
  const formatLastSync = (value: number | null): string => {
    if (!value) return '';
    const parts = new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(new Date(value));
    const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
    return `Sinkron terakhir: ${get('day')} ${get('month')} ${get('year')}, ${get('hour')}:${get('minute')} WIB`;
  };
  const shownTitle = TITLE_KEYS[title] ? t(TITLE_KEYS[title]) : title;
  const shownSubtitle = subtitle
    ? SUBTITLE_KEYS[subtitle]
      ? t(SUBTITLE_KEYS[subtitle])
      : subtitle
    : 'Workspace';

  return (
    <header className="sticky top-0 z-20 border-b border-border bg-surface">
      <div className="mx-auto flex min-h-16 w-full max-w-[1280px] flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3 py-2 sm:px-6 lg:px-8">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <button
            type="button"
            onClick={() => $sidebarOpen.set(!sidebarOpen)}
            aria-controls="workspace-sidebar"
            aria-expanded={sidebarOpen}
            aria-label={sidebarOpen ? t('nav.menuClose') : t('nav.menuOpen')}
            className="tap flex h-10 w-10 shrink-0 items-center justify-center rounded-sm border border-border bg-surface text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface lg:hidden"
          >
            <Menu size={18} strokeWidth={1.9} aria-hidden="true" />
          </button>
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
              {shownSubtitle}
            </p>
            <h1 className="truncate text-[15px] font-semibold text-ink">{shownTitle}</h1>
          </div>
        </div>
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-1.5 sm:gap-3">
          <div id="topbar-actions" className="flex items-center gap-2 empty:hidden"></div>
          {typeof window !== 'undefined' && isDesktopApp() && (
            <div className="flex flex-col items-end gap-0.5">
              <button
                type="button"
                onClick={() => void handleSync()}
                disabled={syncing}
                title={
                  syncing
                    ? 'Menyinkronkan data...'
                    : lastSyncAt
                      ? `Terakhir sinkron: ${new Date(lastSyncAt).toLocaleTimeString('id-ID', {
                          hour: '2-digit',
                          minute: '2-digit',
                          timeZone: 'Asia/Jakarta',
                        })} WIB`
                      : 'Sinkronkan data'
                }
                className="tap inline-flex h-9 items-center gap-1.5 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-muted transition-colors hover:bg-sand hover:text-ink disabled:cursor-not-allowed disabled:opacity-60 sm:h-7 sm:px-2 sm:text-[10px]"
              >
                <RefreshCw
                  size={12}
                  strokeWidth={1.8}
                  aria-hidden="true"
                  className={syncing ? 'animate-spin' : ''}
                />
                {syncing ? 'Menyinkronkan...' : syncStatus === 'online' ? 'Sinkron' : 'Menyambung'}
              </button>
              {lastSyncAt ? (
                <span className="hidden font-mono text-[10px] tabular-nums text-muted sm:inline">
                  {formatLastSync(lastSyncAt)}
                </span>
              ) : null}
            </div>
          )}
          <LangSwitcher />
          <span className="hidden items-center gap-1 font-mono text-[12px] tabular-nums text-muted sm:inline-flex">
            <span data-live-clock>--:--:--</span>
            <span className="text-[9px] uppercase tracking-[0.08em] text-muted">WIB</span>
          </span>
          <span className="hidden items-center gap-1.5 rounded-sm bg-ok-bg px-2 py-0.5 text-[11px] font-medium text-ok-ink sm:inline-flex">
            <span className="live-dot h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true"></span>
            {t('nav.shift')}
          </span>
        </div>
      </div>
    </header>
  );
}
