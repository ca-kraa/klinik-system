import { useCallback, useEffect, useRef, useState } from 'react';
import { Globe, KeyRound } from 'lucide-react';
import { fetchActiveSession, generateDeviceCode } from '../../../lib/api';
import { useI18n } from '../../../lib/i18n';
import { pushToast } from '../../ui/react/Toast';
import LoginCard from './LoginCard';
import Spinner from '../../ui/react/Spinner';

export default function DeviceTokenCard() {
  const { t } = useI18n();
  const [checking, setChecking] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const hasGeneratedRef = useRef(false);

  const generate = useCallback(async (manual = false) => {
    if (!manual && hasGeneratedRef.current) return;
    if (!manual) hasGeneratedRef.current = true;
    setBusy(true);
    const next = await generateDeviceCode();
    setBusy(false);
    if (!next) return;
    setCode(next);
    try {
      await navigator.clipboard.writeText(next);
      pushToast(t('login.deviceTokenAutoCopied'), 'success');
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }, [t]);

  useEffect(() => {
    let active = true;
    void (async () => {
      const result = await fetchActiveSession();
      if (!active) return;
      if (result.status === 'active') {
        setAuthenticated(true);
        void generate();
      }
      setChecking(false);
    })();
    return () => {
      active = false;
    };
  }, [generate]);

  if (checking) {
    return (
      <div className="w-full max-w-[420px] rounded-md border border-border bg-surface p-5 shadow-hairline sm:p-8">
        <p className="text-[12px] text-muted">{t('login.checkingSession')}</p>
      </div>
    );
  }

  if (!authenticated) {
    return <LoginCard />;
  }

  return (
    <div className="w-full max-w-[420px] rounded-md border border-border bg-surface p-5 shadow-hairline sm:p-8">
      <div className="flex h-9 w-9 items-center justify-center rounded-sm bg-sand text-sand-ink" aria-hidden="true">
        <KeyRound size={18} strokeWidth={1.6} />
      </div>
      <h1 className="mt-5 text-[22px] font-semibold leading-tight text-ink">
        {t('login.deviceTokenTitle')}
      </h1>
      <p className="mt-2 text-[12.5px] leading-relaxed text-muted">{t('login.deviceTokenHint')}</p>

      {code ? (
        <>
          <div className="mt-5 rounded-md border border-border bg-bg p-6 text-center">
            <span className="block font-mono text-[28px] font-semibold tracking-[0.2em] text-ink">
              {code}
            </span>
          </div>
          <button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(code);
                pushToast(t('login.deviceTokenAutoCopied'), 'success');
                setCopied(true);
              } catch {
                setCopied(false);
              }
            }}
            className="tap mt-4 flex h-10 w-full items-center justify-center gap-2 rounded-sm border border-border bg-surface px-4 text-sm font-medium text-ink hover:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
          >
            {copied ? t('login.codeCopied') : t('login.copyCode')}
          </button>
        </>
      ) : (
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