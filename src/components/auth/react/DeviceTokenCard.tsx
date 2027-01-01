import { useCallback, useEffect, useRef, useState } from 'react';
import { Globe, KeyRound, Copy, Check, Clock } from 'lucide-react';
import { fetchActiveSession, generateDeviceCode } from '../../../lib/api';
import { useI18n } from '../../../lib/i18n';
import { pushToast } from '../../ui/react/Toast';
import { writeClipboardText } from '../../../lib/clipboard';
import LoginCard from './LoginCard';
import Spinner from '../../ui/react/Spinner';

const CODE_TTL_MS = 10 * 60 * 1000;
const STORAGE_KEY = 'dv_clinic:device-login-code';

interface StoredCode {
  code: string;
  expiresAt: number;
}

const readStored = (): StoredCode | null => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredCode;
    if (typeof parsed?.code !== 'string' || typeof parsed?.expiresAt !== 'number') return null;
    if (parsed.expiresAt <= Date.now()) {
      window.sessionStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
};

const writeStored = (code: string, expiresAt: number): void => {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ code, expiresAt }));
  } catch {
    // ignore
  }
};

const clearStored = (): void => {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
};

const formatCountdown = (ms: number): string => {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

export default function DeviceTokenCard() {
  const { t } = useI18n();
  const [checking, setChecking] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [autoCopiedBadge, setAutoCopiedBadge] = useState(false);
  const [now, setNow] = useState(Date.now());
  const hasGeneratedRef = useRef(false);

  const expired = expiresAt !== null && expiresAt <= now;

  const generate = useCallback(async (manual = false) => {
    if (!manual && hasGeneratedRef.current) return;
    if (!manual) hasGeneratedRef.current = true;
    setBusy(true);
    const next = await generateDeviceCode();
    setBusy(false);
    if (!next) {
      hasGeneratedRef.current = false;
      return;
    }
    const exp = Date.now() + CODE_TTL_MS;
    setCode(next);
    setExpiresAt(exp);
    writeStored(next, exp);
    try {
      const ok = await writeClipboardText(next);
      if (ok) {
        pushToast(t('login.deviceTokenAutoCopied'), 'success');
        setCopied(true);
        setAutoCopiedBadge(true);
        window.setTimeout(() => setAutoCopiedBadge(false), 2500);
      }
    } catch {
      setCopied(false);
    }
  }, [t]);

  // Restore from sessionStorage on mount
  useEffect(() => {
    const stored = readStored();
    if (stored) {
      setCode(stored.code);
      setExpiresAt(stored.expiresAt);
      hasGeneratedRef.current = true;
    }
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      const result = await fetchActiveSession();
      if (!active) return;
      if (result.status === 'active') {
        setAuthenticated(true);
        if (!readStored()) void generate();
      }
      setChecking(false);
    })();
    return () => {
      active = false;
    };
  }, [generate]);

  // Countdown tick
  useEffect(() => {
    if (!expiresAt) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [expiresAt]);

  // Auto-clear expired code
  useEffect(() => {
    if (expired && code) {
      clearStored();
    }
  }, [expired, code]);

  if (checking) {
    return (
      <div className="w-full max-w-sm rounded-md border border-border bg-surface p-5 shadow-hairline sm:p-8">
        <div className="flex items-center gap-2 text-[12px] text-muted">
          <Spinner />
          {t('login.checkingSession')}
        </div>
      </div>
    );
  }

  if (!authenticated) {
    return <LoginCard />;
  }

  const remaining = expiresAt ? expiresAt - now : 0;
  const progress = expiresAt ? Math.max(0, Math.min(100, (remaining / CODE_TTL_MS) * 100)) : 0;

  return (
    <div className="w-full max-w-sm rounded-md border border-border bg-surface p-5 shadow-hairline sm:p-8">
      <div className="flex h-9 w-9 items-center justify-center rounded-sm bg-sand text-sand-ink" aria-hidden="true">
        <KeyRound size={18} strokeWidth={1.6} />
      </div>
      <h1 className="mt-5 text-[22px] font-semibold leading-tight text-ink">
        {t('login.deviceTokenTitle')}
      </h1>
      <p className="mt-2 text-[12.5px] leading-relaxed text-muted">{t('login.deviceTokenHint')}</p>

      {busy && !code && (
        <div className="mt-5 flex items-center gap-2 text-[12.5px] text-muted">
          <Spinner />
          {t('login.preparingCode')}
        </div>
      )}

      {code && !expired && (
        <>
          <div className="mt-5 rounded-md border border-border bg-bg p-6 text-center">
            <span className="block font-mono text-[28px] font-semibold tracking-[0.2em] text-ink">
              {code}
            </span>
          </div>

          {autoCopiedBadge && (
            <p className="mt-2 text-center text-[11px] text-ok-ink">{t('login.codeAutoCopiedBadge')}</p>
          )}

          <div className="mt-4 flex items-center gap-2 text-[12px] text-muted">
            <Clock size={13} strokeWidth={1.6} aria-hidden="true" />
            <span className="font-mono">{formatCountdown(remaining)}</span>
          </div>
          <div className="mt-2 h-1 w-full overflow-hidden rounded-sm bg-border">
            <div
              className="h-full bg-brand transition-all duration-1000"
              style={{ width: `${progress}%` }}
            />
          </div>

          <button
            type="button"
            onClick={async () => {
              const ok = await writeClipboardText(code);
              if (ok) {
                pushToast(t('login.deviceTokenAutoCopied'), 'success');
                setCopied(true);
                window.setTimeout(() => setCopied(false), 2000);
              }
            }}
            className="tap mt-4 flex h-10 w-full items-center justify-center gap-2 rounded-sm border border-border bg-surface px-4 text-sm font-medium text-ink hover:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
          >
            {copied ? <Check size={15} strokeWidth={1.8} aria-hidden="true" /> : <Copy size={15} strokeWidth={1.8} aria-hidden="true" />}
            {copied ? t('login.codeCopied') : t('login.copyCode')}
          </button>
        </>
      )}

      {expired && (
        <div className="mt-5 space-y-3">
          <p className="text-[12.5px] text-warn-ink">{t('login.codeExpired')}</p>
          <button
            type="button"
            onClick={() => {
              clearStored();
              setCode(null);
              setExpiresAt(null);
              hasGeneratedRef.current = false;
              void generate(true);
            }}
            disabled={busy}
            className="tap flex h-10 w-full items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy ? <Spinner /> : <Globe size={15} strokeWidth={1.8} aria-hidden="true" />}
            {busy ? t('login.processing') : t('login.codeGenerate')}
          </button>
        </div>
      )}

      {!code && !busy && !expired && (
        <button
          type="button"
          onClick={() => void generate(true)}
          disabled={busy}
          className="tap mt-5 flex h-10 w-full items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy ? <Spinner /> : <Globe size={15} strokeWidth={1.8} aria-hidden="true" />}
          {busy ? t('login.processing') : t('login.codeGenerate')}
        </button>
      )}
    </div>
  );
}