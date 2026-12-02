import { useEffect, useMemo, useState } from 'react';
import { useStore } from '@nanostores/react';
import { ClipboardList, Megaphone, Pill, RotateCcw, Stethoscope, Volume2 } from 'lucide-react';
import Segmented from '../../ui/react/Segmented';
import Select from '../../ui/react/Select';
import ToastHost, { pushToast } from '../../ui/react/Toast';
import { $bookings, $prescriptions, updateBookingStatus } from '../../../stores/clinic';
import AccessDenied from '../AccessDenied';
import { SessionCheck, useWorkspaceAccess } from '../WorkspaceGate';
import {
  CALL_LANGUAGES,
  CALL_POINTS,
  announceCall,
  canSpeak,
  isFemaleVoice,
  listVoices,
  type CallLanguage,
  type CallPoint,
} from '../../../lib/announce';
import { formatClock } from '../../../lib/format';
import { queueOf } from '../../../lib/queue';
import { ROLE_LABEL, type StaffRole } from '../../../stores/seed';

const POINT_OPTIONS: { value: CallPoint; label: string }[] = [
  { value: 'register', label: 'Pendaftaran' },
  { value: 'dokter', label: 'Dokter' },
  { value: 'apoteker', label: 'Apoteker' },
];

const LANGUAGE_OPTIONS: { value: CallLanguage; label: string }[] = [
  { value: 'id', label: 'Indonesia' },
  { value: 'en', label: 'English' },
];

const RATE_OPTIONS = [
  { value: '0.85', label: 'Lambat' },
  { value: '1', label: 'Normal' },
  { value: '1.2', label: 'Cepat' },
];

const POINT_ICON: Record<CallPoint, typeof Megaphone> = {
  register: ClipboardList,
  dokter: Stethoscope,
  apoteker: Pill,
};

const LANG_KEY = 'dv_clinic:call-lang';
const VOICE_KEY = 'dv_clinic:call-voice';
const RATE_KEY = 'dv_clinic:call-rate';

const initialPoint = (role: StaffRole): CallPoint => {
  if (role === 'dokter') return 'dokter';
  if (role === 'apoteker') return 'apoteker';
  return 'register';
};

interface Candidate {
  key: string;
  code: string;
  name: string;
  meta: string;
}

interface CurrentCall {
  code: string;
  name: string;
  point: CallPoint;
  at: string;
}

export default function PanggilanView() {
  const bookings = useStore($bookings);
  const prescriptions = useStore($prescriptions);

  const [manualPoint, setManualPoint] = useState<CallPoint | null>(null);
  const [current, setCurrent] = useState<CurrentCall | null>(null);
  const [voiceReady, setVoiceReady] = useState(true);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [lang, setLang] = useState<CallLanguage>('id');
  const [voiceURI, setVoiceURI] = useState('auto');
  const [rate, setRate] = useState(1);

  useEffect(() => {
    setVoiceReady(canSpeak());

    try {
      const savedLang = window.localStorage.getItem(LANG_KEY);
      if (savedLang === 'id' || savedLang === 'en') setLang(savedLang);
      const savedVoice = window.localStorage.getItem(VOICE_KEY);
      if (savedVoice) setVoiceURI(savedVoice);
      const savedRate = Number(window.localStorage.getItem(RATE_KEY));
      if (Number.isFinite(savedRate) && savedRate >= 0.5 && savedRate <= 1.5) setRate(savedRate);
    } catch {
      /* localStorage bisa diblokir; preferensi cukup berlaku di sesi ini. */
    }

    if (!canSpeak()) return;
    const loadVoices = () => setVoices(listVoices());
    loadVoices();
    window.speechSynthesis.addEventListener('voiceschanged', loadVoices);
    // Chrome kadang mengisi daftar voice setelah beberapa ratus milidetik.
    const retry = window.setTimeout(loadVoices, 500);
    return () => {
      window.clearTimeout(retry);
      window.speechSynthesis.removeEventListener('voiceschanged', loadVoices);
    };
  }, []);

  // Voice mengikuti bahasa panggilan: Indonesia hanya id-ID, English hanya en-*.
  const languageVoices = useMemo(
    () => voices.filter((voice) => voice.lang.toLowerCase().startsWith(lang)),
    [voices, lang],
  );

  const sortedVoices = useMemo(
    () =>
      languageVoices.slice().sort((a, b) => {
        return Number(isFemaleVoice(b)) - Number(isFemaleVoice(a)) || a.name.localeCompare(b.name);
      }),
    [languageVoices],
  );

  const voiceOptions = useMemo(
    () => [
      { value: 'auto', label: `Otomatis (voice ${CALL_LANGUAGES[lang].label} terbaik)` },
      ...sortedVoices.map((voice) => ({
        value: voice.voiceURI,
        label: `${voice.name} · ${voice.lang}${isFemaleVoice(voice) ? ' · perempuan' : ''}`,
      })),
    ],
    [sortedVoices, lang],
  );

  const femaleLanguageVoices = languageVoices.filter(isFemaleVoice);

  const voiceValue = voiceOptions.some((option) => option.value === voiceURI) ? voiceURI : 'auto';

  const { mounted, me, allowed } = useWorkspaceAccess(['register', 'dokter', 'apoteker', 'superadmin']);

  if (!mounted) return <SessionCheck />;
  if (!me) return <AccessDenied signedIn={false} />;
  if (!allowed) return <AccessDenied signedIn role={me.role} />;

  const canSwitch = me.role === 'superadmin';
  const point: CallPoint = canSwitch ? manualPoint ?? 'register' : initialPoint(me.role);
  const destination = CALL_POINTS[point][lang];

  const todayQueue = queueOf(bookings, 'today');

  const candidates: Candidate[] =
    point === 'apoteker'
      ? prescriptions
          .filter((rx) => rx.status === 'Ready for Pickup')
          .map((rx) => ({
            key: rx.id,
            code: rx.code,
            name: rx.patient,
            meta: `${rx.id} · siap ${rx.arrival}`,
          }))
      : todayQueue
          .filter((booking) => booking.status === (point === 'register' ? 'Booked' : 'Checked-In'))
          .map((booking) => ({
            key: booking.code,
            code: booking.code,
            name: booking.name,
            meta: `${booking.category} · ${booking.time}`,
          }));

  const voiceArg = voiceValue === 'auto' ? null : voiceValue;

  const changeLang = (value: CallLanguage) => {
    setLang(value);
    // Voice yang dipilih manual ikut direset kalau bahasanya tidak cocok lagi.
    const chosen = voices.find((voice) => voice.voiceURI === voiceURI);
    if (chosen && !chosen.lang.toLowerCase().startsWith(value)) {
      setVoiceURI('auto');
      try {
        window.localStorage.setItem(VOICE_KEY, 'auto');
      } catch {
        /* abaikan */
      }
    }
    try {
      window.localStorage.setItem(LANG_KEY, value);
    } catch {
      /* abaikan */
    }
  };

  const changeVoice = (value: string) => {
    setVoiceURI(value);
    try {
      window.localStorage.setItem(VOICE_KEY, value);
    } catch {
      /* abaikan */
    }
  };

  const changeRate = (value: string) => {
    const next = Number(value);
    setRate(next);
    try {
      window.localStorage.setItem(RATE_KEY, String(next));
    } catch {
      /* abaikan */
    }
  };

  const call = (candidate: Candidate) => {
    const spoken = announceCall(point, candidate.code, { lang, voiceURI: voiceArg, rate });
    setCurrent({ code: candidate.code, name: candidate.name, point, at: formatClock(new Date()) });

    if (point === 'dokter') updateBookingStatus(candidate.code, 'In Room');

    pushToast(
      spoken
        ? `${candidate.code} dipanggil ke ${destination}.`
        : `${candidate.code} dipanggil, tetapi browser ini tidak mendukung suara.`,
    );
  };

  const repeat = () => {
    if (!current) return;
    const spoken = announceCall(current.point, current.code, { lang, voiceURI: voiceArg, rate });
    pushToast(spoken ? `Panggilan ${current.code} diulang.` : 'Browser ini tidak mendukung suara.');
  };

  const testSpeaker = () => {
    const spoken = announceCall(point, 'TES-000', { lang, voiceURI: voiceArg, rate });
    pushToast(spoken ? 'Tes suara diputar lewat speaker perangkat ini.' : 'Browser ini tidak mendukung suara.');
  };

  const PointIcon = POINT_ICON[point];

  return (
    <div className="space-y-4">
      <div className="anim-fade-up flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-surface p-4 shadow-hairline">
        <div className="flex items-start gap-3">
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-sand text-sand-ink"
            aria-hidden="true"
          >
            <PointIcon size={16} strokeWidth={1.7} />
          </span>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">Panggilan antrean</p>
            <h2 className="mt-0.5 text-[15px] font-semibold text-ink">
              {CALL_POINTS[point].label} · {ROLE_LABEL[me.role]}
            </h2>
            <p className="mt-0.5 text-[12px] text-muted">
              Suara keluar dari perangkat ini. Sambungkan speaker (Bluetooth / aux) sebelum memanggil.
            </p>
          </div>
        </div>

        {canSwitch ? (
          <Segmented
            ariaLabel="Tujuan panggilan"
            value={point}
            onChange={(value) => setManualPoint(value as CallPoint)}
            options={POINT_OPTIONS}
          />
        ) : (
          <span className="rounded-sm border border-border bg-surface-alt px-2.5 py-1 font-mono text-[11px] tabular-nums text-muted">
            Tujuan: {destination}
          </span>
        )}
      </div>

      <div className="anim-fade-up rounded-md border border-border bg-surface p-4 shadow-hairline">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">Bahasa panggilan</p>
            <Segmented
              ariaLabel="Bahasa panggilan"
              value={lang}
              onChange={(value) => changeLang(value as CallLanguage)}
              options={LANGUAGE_OPTIONS}
            />
          </div>
          <div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">Kecepatan suara</p>
            <Segmented
              ariaLabel="Kecepatan suara"
              value={String(rate)}
              onChange={changeRate}
              options={RATE_OPTIONS}
            />
          </div>
          <div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">Suara</p>
            <Select
              value={voiceValue}
              options={voiceOptions}
              onChange={changeVoice}
              ariaLabel="Suara panggilan"
              placeholder={voiceReady ? 'Mendeteksi voice…' : 'Browser tanpa suara'}
              disabled={!voiceReady}
            />
          </div>
        </div>
        <p className="mt-3 text-[11px] leading-relaxed text-muted">
          {CALL_LANGUAGES[lang].label} ·{' '}
          {voiceReady
            ? `${languageVoices.length} voice ${CALL_LANGUAGES[lang].label} terdeteksi`
            : 'browser ini tanpa Web Speech API'}{' '}
          · {femaleLanguageVoices.length} voice perempuan.
          {voiceReady && femaleLanguageVoices.length === 0 && (
            <>
              {' '}
              {lang === 'id'
                ? 'Belum ada voice perempuan berbahasa Indonesia di perangkat ini, jadi teks Indonesia memakai voice id-ID yang tersedia (bisa terdengar pria). Pasang voice id-ID perempuan di pengaturan bahasa Windows, atau pakai voice natural “Microsoft Gadis Online” bila tersedia.'
                : 'Belum ada voice perempuan berbahasa Inggris di perangkat ini, jadi teks Inggris memakai voice en-* yang tersedia.'}
            </>
          )}
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <section className="anim-fade-up anim-delay-1 rounded-md border border-border bg-surface p-5 shadow-hairline sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">Sedang dipanggil</p>
            <span className="inline-flex items-center gap-1.5 rounded-sm bg-ok-bg px-2 py-0.5 text-[10px] font-medium uppercase tracking-[0.06em] text-ok-ink">
              <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
              {voiceReady ? 'Suara siap' : 'Suara tidak didukung'}
            </span>
          </div>

          {current ? (
            <div className="pt-5">
              <p className="break-words font-mono text-[56px] font-semibold leading-none tabular-nums tracking-[-0.02em] text-ink sm:text-[80px]">
                {current.code}
              </p>
              <p className="mt-3 text-[15px] font-medium text-ink">{current.name}</p>
              <p className="mt-1 text-[12px] text-muted">
                {lang === 'en' ? 'Please proceed to the' : 'Silakan menuju'}{' '}
                {CALL_POINTS[current.point][lang]} ·{' '}
                {lang === 'en' ? 'called at' : 'dipanggil'}{' '}
                <span className="font-mono tabular-nums">{current.at}</span> WIB
              </p>
            </div>
          ) : (
            <div className="px-2 py-14 text-center">
              <p className="font-mono text-[40px] font-semibold leading-none tabular-nums text-muted sm:text-[52px]">
                — — —
              </p>
              <p className="mt-3 text-[13px] font-medium text-ink">Belum ada panggilan.</p>
              <p className="mt-1 text-[12px] text-muted">
                Pilih pasien di antrean, lalu tekan Panggil.
              </p>
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-border pt-4">
            <button
              type="button"
              onClick={repeat}
              disabled={!current}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-sm border border-border bg-surface px-3.5 text-[12px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:opacity-40"
            >
              <RotateCcw size={14} strokeWidth={1.7} aria-hidden="true" />
              Ulangi panggilan
            </button>
            <button
              type="button"
              onClick={testSpeaker}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-sm border border-border bg-surface px-3.5 text-[12px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
            >
              <Volume2 size={14} strokeWidth={1.7} aria-hidden="true" />
              Tes speaker
            </button>
            <p className="text-[11px] text-muted">
              Panggilan berbunyi satu kali; pakai Ulangi bila pasien belum datang.
            </p>
          </div>
        </section>

        <section className="anim-fade-up anim-delay-2 rounded-md border border-border bg-surface shadow-hairline">
          <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">Antrean</p>
              <p className="mt-0.5 flex items-center gap-1.5 text-[14px] font-semibold text-ink">
                <Megaphone size={14} strokeWidth={1.8} aria-hidden="true" /> Menunggu panggilan
              </p>
            </div>
            <span className="rounded-sm border border-border bg-surface-alt px-2 py-0.5 font-mono text-[11px] tabular-nums text-muted">
              {candidates.length}
            </span>
          </div>

          {candidates.length === 0 ? (
            <p className="px-4 py-10 text-center text-[12px] text-muted">
              {point === 'apoteker'
                ? 'Belum ada resep berstatus siap diambil.'
                : point === 'dokter'
                  ? 'Belum ada pasien check-in yang menunggu.'
                  : 'Belum ada pasien yang menunggu di pendaftaran.'}
            </p>
          ) : (
            <ul className="scroll-slim max-h-[420px] overflow-y-auto">
              {candidates.map((candidate) => (
                <li
                  key={candidate.key}
                  className="flex items-center justify-between gap-3 border-b border-border px-4 py-3 last:border-b-0"
                >
                  <div className="min-w-0">
                    <p className="font-mono text-[12px] font-semibold tabular-nums text-ink">{candidate.code}</p>
                    <p className="truncate text-[13px] text-ink">{candidate.name}</p>
                    <p className="mt-0.5 text-[11px] text-muted">{candidate.meta}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => call(candidate)}
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-sm border border-brand bg-brand px-2.5 text-[11px] font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                  >
                    <Megaphone size={12} strokeWidth={1.9} aria-hidden="true" />
                    Panggil
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <ToastHost />
    </div>
  );
}
