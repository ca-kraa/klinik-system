import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, Printer } from 'lucide-react';
import DateField from '../../ui/react/DateField';
import Drawer from '../../ui/react/Drawer';
import BodyMap, { describeBodyMap, BodyFigure } from './BodyMap';
import type { CurrentMedication, MedicalRecord } from '../../../stores/clinic';
import { CLINIC, DOCTOR, type Booking } from '../../../stores/seed';

const inputClass =
  'h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg';

const areaClass =
  'w-full rounded-sm border border-border bg-surface p-3 text-[13px] leading-relaxed text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg';

function Section({
  letter,
  title,
  hint,
  children,
}: {
  letter: string;
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-md border border-border bg-surface p-4 shadow-hairline">
      <div className="flex items-start gap-2.5">
        <span
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-sm bg-sand font-mono text-[11px] font-semibold text-sand-ink"
          aria-hidden="true"
        >
          {letter}
        </span>
        <div className="min-w-0">
          <h3 className="text-[13px] font-semibold text-ink">{title}</h3>
          {hint && <p className="mt-0.5 text-[11px] leading-relaxed text-muted">{hint}</p>}
        </div>
      </div>
      <div className="mt-3 space-y-3 border-t border-border pt-3">{children}</div>
    </section>
  );
}

function TextField({
  label,
  value,
  onChange,
  placeholder,
  type = 'text',
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[12px] font-medium text-ink">{label}</span>
      <input
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={`${inputClass} ${type === 'date' ? 'font-mono tabular-nums' : ''}`}
        placeholder={placeholder}
      />
    </label>
  );
}

function AreaField({
  label,
  value,
  onChange,
  rows = 3,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  placeholder?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[12px] font-medium text-ink">{label}</span>
      <textarea
        rows={rows}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={areaClass}
        placeholder={placeholder}
      />
    </label>
  );
}

function ChipGroup({
  label,
  options,
  value,
  onChange,
  single = false,
}: {
  label: string;
  options: string[];
  value: string[];
  onChange: (next: string[]) => void;
  single?: boolean;
}) {
  const toggle = (option: string) => {
    if (single) {
      onChange(value.includes(option) ? [] : [option]);
      return;
    }
    onChange(value.includes(option) ? value.filter((item) => item !== option) : [...value, option]);
  };

  return (
    <div>
      <span className="mb-1.5 block text-[12px] font-medium text-ink">{label}</span>
      <div className="flex flex-wrap gap-1.5">
        {options.map((option) => {
          const active = value.includes(option);
          return (
            <button
              key={option}
              type="button"
              aria-pressed={active}
              onClick={() => toggle(option)}
              className={`rounded-sm border px-2 py-1 text-[11px] transition-colors focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface ${
                active
                  ? 'border-brand bg-brand text-white'
                  : 'border-border bg-surface text-muted hover:bg-sand hover:text-ink'
              }`}
            >
              {option}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Baris tabel hanya dicetak bila ada isinya supaya rekam medis tetap ringkas. */
function printRows(rows: Array<[string, string | undefined]>): Array<[string, string]> {
  return rows
    .map(([label, value]) => [label, (value ?? '').trim()] as [string, string])
    .filter(([, value]) => value.length > 0);
}

function PrintTable({
  title,
  rows,
  children,
}: {
  title: string;
  rows?: Array<[string, string | undefined]>;
  children?: ReactNode;
}) {
  const visible = printRows(rows ?? []);
  if (visible.length === 0 && !children) return null;
  return (
    <table className="print-table mt-3 w-full border-collapse text-left text-[10px]">
      <thead>
        <tr>
          <th colSpan={2} className="border border-border px-2 py-1 text-[9px] font-semibold uppercase tracking-[0.1em]">
            {title}
          </th>
        </tr>
      </thead>
      <tbody className="align-top">
        {visible.map(([label, value]) => (
          <tr key={label}>
            <th scope="row" className="print-label w-[38mm] border border-border px-2 py-1 font-medium">
              {label}
            </th>
            <td className="whitespace-pre-wrap border border-border px-2 py-1">{value}</td>
          </tr>
        ))}
        {children}
      </tbody>
    </table>
  );
}

interface Props {
  open: boolean;
  onClose: () => void;
  booking: Booking;
  record: MedicalRecord;
  onSave: (record: MedicalRecord) => void;
}

export default function MedicalRecordDrawer({ open, onClose, booking, record, onSave }: Props) {
  const [draft, setDraft] = useState<MedicalRecord>(record);
  const printRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) setDraft(record);
    // Muat ulang hanya saat drawer dibuka atau pasien berganti.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, booking.code]);

  const set = <K extends keyof MedicalRecord>(key: K, value: MedicalRecord[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));

  const medications: CurrentMedication[] = draft.currentMedications ?? [];
  const setMedications = (next: CurrentMedication[]) => set('currentMedications', next);
  const updateMedication = (index: number, key: keyof CurrentMedication, value: string) =>
    setMedications(
      medications.map((medication, itemIndex) =>
        itemIndex === index ? { ...medication, [key]: value } : medication,
      ),
    );
  const addMedication = () =>
    setMedications([...medications, { name: '', dose: '', frequency: '' }]);
  const removeMedication = (index: number) =>
    setMedications(medications.filter((_, itemIndex) => itemIndex !== index));

  const medicationLines = medications
    .map((medication) =>
      [medication.name.trim(), medication.dose.trim(), medication.frequency.trim()]
        .filter(Boolean)
        .join(' — '),
    )
    .filter(Boolean);
  const medsText = [...medicationLines, draft.currentMeds.trim()].filter(Boolean).join('; ');

  const recordDate = booking.date
    ? new Date(`${booking.date}T00:00:00`).toLocaleDateString('id-ID', { dateStyle: 'long' })
    : new Date().toLocaleDateString('id-ID', { dateStyle: 'long' });
  const bodyMapText = describeBodyMap(draft.bodyMap);

  // Cetak di jendela baru agar rekam medis panjang bisa terpotong rapi per halaman.
  const printRecord = () => {
    const node = printRef.current;
    if (!node) {
      window.print();
      return;
    }
    const win = window.open('', '_blank', 'width=900,height=800');
    if (!win) {
      window.print();
      return;
    }
    // Link stylesheet harus absolut: jendela baru ber-URL about:blank, path relatif gagal dimuat.
    const styles = Array.from(document.querySelectorAll('link[rel="stylesheet"], style'))
      .map((element) => {
        if (element.tagName === 'LINK') {
          const href = (element as HTMLLinkElement).href;
          return href ? `<link rel="stylesheet" href="${href}" />` : '';
        }
        return element.outerHTML;
      })
      .join('');
    const printStyles = `
      @page { size: A4; margin: 13mm 14mm 15mm; }
      html, body { margin: 0; padding: 0; background: #fff !important; color: #111; }
      body {
        font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
      .print-area {
        display: block !important;
        position: static !important;
        inset: auto !important;
        width: auto !important;
        max-width: none !important;
        margin: 0 !important;
        padding: 0 !important;
        border: 0 !important;
        border-radius: 0 !important;
        box-shadow: none !important;
        background: #fff !important;
      }
      .print-area table { width: 100%; border-collapse: collapse; }
      .print-area tr, .print-area .avoid-break { break-inside: avoid; page-break-inside: avoid; }
      .print-area thead { display: table-header-group; }
      .print-area .print-table { margin-top: 3mm; }
      .print-area .print-table th,
      .print-area .print-table td,
      .print-area .print-identity th,
      .print-area .print-identity td {
        border: 0.2mm solid #b3ac9e !important;
        padding: 1.1mm 1.8mm !important;
        vertical-align: top;
        text-align: left;
      }
      .print-area .print-table thead th {
        background: #f1eee6 !important;
        font-size: 8pt;
        letter-spacing: 0.08em;
        text-transform: uppercase;
      }
      .print-area .print-table th.print-label {
        width: 36mm;
        font-weight: 600;
        color: #4a453b;
      }
      .print-area .print-identity th {
        width: 27mm;
        background: #f7f5ef !important;
        font-weight: 600;
        color: #4a453b;
      }
    `;
    win.document.title = `Rekam Medis — ${booking.name}`;
    win.document.head.innerHTML = `<meta charset="utf-8" />${styles}<style>${printStyles}</style>`;
    win.document.body.innerHTML = node.outerHTML;
    win.document.close();
    win.focus();
    window.setTimeout(() => win.print(), 350);
    // Menutup popup cetak juga menutup formulir rekam medis di belakangnya.
    const timer = window.setInterval(() => {
      if (!win.closed) return;
      window.clearInterval(timer);
      onClose();
    }, 400);
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      eyebrow="Rekam medis rawat jalan"
      title="Formulir Rekam Medis"
      widthClass="sm:w-[640px]"
      bodyClass="bg-bg"
      footer={
        <div className="flex gap-2">
          <button
            type="button"
            onClick={printRecord}
            className="inline-flex h-10 shrink-0 items-center gap-2 rounded-sm border border-border bg-surface px-4 text-sm font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
          >
            <Printer size={14} strokeWidth={1.7} aria-hidden="true" />
            Cetak
          </button>
          <button
            type="button"
            onClick={() => onSave(draft)}
            className="h-10 flex-1 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
          >
            Simpan Rekam Medis
          </button>
        </div>
      }
    >
      <div className="space-y-3">
        <div className="rounded-md border border-border bg-surface p-4 shadow-hairline">
          <p className="text-[13px] font-semibold text-ink">{booking.name}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] tabular-nums text-muted">
            <span>{booking.rm ?? 'Tanpa RM'}</span>
            <span aria-hidden="true">·</span>
            <span>{booking.code}</span>
            <span aria-hidden="true">·</span>
            <span>{booking.time}</span>
          </p>
          <p className="mt-1 text-[11px] text-muted">
            Rekam medis ini hanya dapat dibuka oleh dokter dan Super Admin.
          </p>
          {draft.allergies.trim() !== '' && (
            <p className="mt-2 flex items-start gap-1.5 rounded-sm bg-danger-bg px-2.5 py-2 text-[11px] leading-relaxed text-danger-ink">
              <AlertTriangle size={12} strokeWidth={1.9} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>
                <span className="font-semibold">Alergi:</span> {draft.allergies}
              </span>
            </p>
          )}
        </div>

        <Section letter="B" title="Anamnesis">
          <AreaField
            label="Keluhan utama"
            value={draft.chiefComplaint}
            onChange={(value) => set('chiefComplaint', value)}
            rows={2}
            placeholder="Keluhan yang paling mengganggu pasien"
          />
          <AreaField
            label="Riwayat penyakit sekarang"
            value={draft.presentIllness}
            onChange={(value) => set('presentIllness', value)}
            rows={3}
            placeholder="Awitan, durasi, lokasi, perjalanan, gejala penyerta, terapi dan respons"
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              label="Riwayat penyakit dahulu"
              value={draft.pastHistory}
              onChange={(value) => set('pastHistory', value)}
            />
            <TextField
              label="Riwayat keluarga"
              value={draft.familyHistory}
              onChange={(value) => set('familyHistory', value)}
            />
          </div>
          <AreaField
            label="Alergi (obat / makanan / bahan kontak)"
            value={draft.allergies}
            onChange={(value) => set('allergies', value)}
            rows={2}
            placeholder="Tulis jenis alergi dan reaksinya, mis. Sulfa — ruam; Hidroquinon — iritasi."
          />
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-ink">Obat yang sedang digunakan</span>
              <button
                type="button"
                onClick={addMedication}
                className="inline-flex h-7 items-center gap-1 rounded-sm border border-border bg-surface px-2 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
              >
                + Tambah obat
              </button>
            </div>
            {medications.length === 0 ? (
              <p className="mt-1.5 rounded-sm border border-dashed border-border px-3 py-2 text-[11px] text-muted">
                Belum ada obat tercatat. Tambahkan nama obat, dosis, dan frekuensi.
              </p>
            ) : (
              <div className="mt-2 space-y-1.5">
                <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_28px] gap-1.5 px-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-muted">
                  <span>Nama obat</span>
                  <span>Dosis &amp; frekuensi</span>
                  <span aria-hidden="true" />
                </div>
                {medications.map((medication, index) => (
                  <div
                    key={index}
                    className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_28px] items-start gap-1.5"
                  >
                    <input
                      value={medication.name}
                      onChange={(event) => updateMedication(index, 'name', event.target.value)}
                      placeholder="Nama obat"
                      aria-label={`Nama obat ${index + 1}`}
                      className="h-9 w-full rounded-sm border border-border bg-surface px-2.5 text-[12px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                    />
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        value={medication.dose}
                        onChange={(event) => updateMedication(index, 'dose', event.target.value)}
                        placeholder="Dosis"
                        aria-label={`Dosis obat ${index + 1}`}
                        className="h-9 w-full rounded-sm border border-border bg-surface px-2.5 text-[12px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                      />
                      <input
                        value={medication.frequency}
                        onChange={(event) => updateMedication(index, 'frequency', event.target.value)}
                        placeholder="Frekuensi"
                        aria-label={`Frekuensi obat ${index + 1}`}
                        className="h-9 w-full rounded-sm border border-border bg-surface px-2.5 text-[12px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => removeMedication(index)}
                      aria-label={`Hapus obat ${index + 1}`}
                      className="flex h-9 w-7 items-center justify-center rounded-sm border border-border text-muted hover:bg-danger-bg hover:text-danger-ink"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
            {draft.currentMeds.trim() !== '' && (
              <p className="mt-1.5 text-[10px] leading-relaxed text-muted">
                Catatan obat lama: {draft.currentMeds}
              </p>
            )}
          </div>
        </Section>

        <Section letter="C" title="Pemeriksaan fisik umum">
          <div className="grid gap-3 sm:grid-cols-2">
            <ChipGroup
              label="Keadaan umum"
              options={['Baik', 'Sedang', 'Lemah']}
              value={draft.generalCondition ? [draft.generalCondition] : []}
              onChange={(next) => set('generalCondition', (next[0] as MedicalRecord['generalCondition']) ?? '')}
              single
            />
            <ChipGroup
              label="Kesadaran"
              options={['Compos mentis', 'Lainnya']}
              value={draft.consciousness ? [draft.consciousness] : []}
              onChange={(next) => set('consciousness', (next[0] as MedicalRecord['consciousness']) ?? '')}
              single
            />
          </div>
          {draft.consciousness === 'Lainnya' && (
            <TextField
              label="Keterangan kesadaran"
              value={draft.consciousnessNote}
              onChange={(value) => set('consciousnessNote', value)}
              placeholder="mis. somnolen, apatis"
            />
          )}
          <div className="grid gap-3 sm:grid-cols-3">
            <TextField label="TD (mmHg)" value={draft.bloodPressure} onChange={(value) => set('bloodPressure', value)} placeholder="120/80" />
            <TextField label="Nadi (x/menit)" value={draft.pulse} onChange={(value) => set('pulse', value)} placeholder="80" />
            <TextField label="Suhu (°C)" value={draft.temperature} onChange={(value) => set('temperature', value)} placeholder="36.8" />
            <TextField label="RR (x/menit)" value={draft.respiratoryRate} onChange={(value) => set('respiratoryRate', value)} placeholder="18" />
            <TextField label="BB (kg)" value={draft.weight} onChange={(value) => set('weight', value)} placeholder="60" />
            <TextField label="TB (cm)" value={draft.height} onChange={(value) => set('height', value)} placeholder="165" />
          </div>
          <AreaField
            label="Catatan pemeriksaan umum"
            value={draft.generalNotes}
            onChange={(value) => set('generalNotes', value)}
            rows={2}
          />
        </Section>

        <Section letter="D" title="Pemeriksaan dermatologi — kulit dan adneksa">
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField label="Lokasi lesi" value={draft.lesionLocation} onChange={(value) => set('lesionLocation', value)} />
            <TextField
              label="Jumlah / distribusi"
              value={draft.lesionDistribution}
              onChange={(value) => set('lesionDistribution', value)}
            />
            <TextField
              label="Morfologi lesi"
              value={draft.lesionMorphology}
              onChange={(value) => set('lesionMorphology', value)}
              placeholder="makula, papul, plak, vesikel"
            />
            <TextField
              label="Ukuran / warna / karakter"
              value={draft.lesionCharacter}
              onChange={(value) => set('lesionCharacter', value)}
            />
          </div>
          <AreaField
            label="Deskripsi klinis / temuan penting"
            value={draft.skinDescription}
            onChange={(value) => set('skinDescription', value)}
            rows={3}
          />
          <ChipGroup
            label="Adneksa"
            options={['Rambut', 'Kuku', 'Mukosa', 'Kelenjar', 'Tidak diperiksa']}
            value={draft.adnexa}
            onChange={(next) => set('adnexa', next)}
          />
          <ChipGroup
            label="Penunjang bila perlu"
            options={['KOH', 'Tzanck', 'Dermoskopi', "Wood's lamp", 'Biopsi', 'Lainnya']}
            value={draft.dermSupport}
            onChange={(next) => set('dermSupport', next)}
          />
          <div>
            <span className="mb-1.5 block text-[12px] font-medium text-ink">Peta lokasi lesi</span>
            <BodyMap value={draft.bodyMap} onChange={(next) => set('bodyMap', next)} />
          </div>
        </Section>

        <Section letter="E" title="Pemeriksaan venereologi" hint="Isi bila relevan.">
          <AreaField
            label="Keluhan / riwayat seksual relevan secara klinis / riwayat IMS"
            value={draft.veneralHistory}
            onChange={(value) => set('veneralHistory', value)}
            rows={3}
          />
          <ChipGroup
            label="Keluhan"
            options={['Disuria', 'Sekret uretra', 'Keputihan', 'Ulkus', 'Vesikel', 'Pruritus', 'Nyeri', 'Lainnya']}
            value={draft.veneralSymptoms}
            onChange={(next) => set('veneralSymptoms', next)}
          />
          <AreaField
            label="Pemeriksaan genital / perianal / area terkait"
            value={draft.genitalExam}
            onChange={(value) => set('genitalExam', value)}
            rows={3}
            placeholder="Lokasi dan deskripsi"
          />
          <ChipGroup
            label="Penunjang bila perlu"
            options={[
              'Gram',
              'Mikroskopis sekret',
              'NAAT/PCR',
              'VDRL/RPR',
              'TPHA/TPPA',
              'HIV',
              'HBsAg',
              'Anti-HCV',
              'Kultur',
            ]}
            value={draft.veneralSupport}
            onChange={(next) => set('veneralSupport', next)}
          />
          <AreaField
            label="Hasil / interpretasi / konseling"
            value={draft.veneralResult}
            onChange={(value) => set('veneralResult', value)}
            rows={3}
          />
        </Section>

        <Section letter="F" title="Pemeriksaan estetika" hint="Isi bila relevan.">
          <AreaField
            label="Keluhan dan tujuan / ekspektasi pasien"
            value={draft.aestheticGoals}
            onChange={(value) => set('aestheticGoals', value)}
            rows={2}
          />
          <ChipGroup
            label="Jenis kulit"
            options={['Normal', 'Berminyak', 'Kering', 'Kombinasi', 'Sensitif']}
            value={draft.skinType ? [draft.skinType] : []}
            onChange={(next) => set('skinType', (next[0] as MedicalRecord['skinType']) ?? '')}
            single
          />
          <ChipGroup
            label="Temuan"
            options={['Acne/skar', 'Melasma', 'PIH/PIE', 'Photoaging', 'Kerutan', 'Pori', 'Laxity', 'Rambut', 'Lainnya']}
            value={draft.aestheticFindings}
            onChange={(next) => set('aestheticFindings', next)}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <ChipGroup
              label="Fitzpatrick"
              options={['I', 'II', 'III', 'IV', 'V', 'VI']}
              value={draft.fitzpatrick ? [draft.fitzpatrick] : []}
              onChange={(next) => set('fitzpatrick', (next[0] as MedicalRecord['fitzpatrick']) ?? '')}
              single
            />
            <TextField
              label="Skor / derajat bila digunakan"
              value={draft.aestheticScore}
              onChange={(value) => set('aestheticScore', value)}
            />
            <TextField
              label="Riwayat tindakan estetika"
              value={draft.aestheticHistory}
              onChange={(value) => set('aestheticHistory', value)}
            />
            <ChipGroup
              label="Foto klinis"
              options={['Ada', 'Tidak']}
              value={draft.clinicalPhoto ? [draft.clinicalPhoto] : []}
              onChange={(next) => set('clinicalPhoto', (next[0] as MedicalRecord['clinicalPhoto']) ?? '')}
              single
            />
          </div>
          <AreaField
            label="Temuan / penilaian dan area yang akan ditangani"
            value={draft.aestheticAssessment}
            onChange={(value) => set('aestheticAssessment', value)}
            rows={3}
          />
          <AreaField
            label="Rencana tindakan estetika"
            value={draft.aestheticPlan}
            onChange={(value) => set('aestheticPlan', value)}
            rows={3}
            placeholder="Jenis, area, parameter/produk bila relevan"
          />
        </Section>

        <Section letter="G" title="Diagnosis">
          <TextField
            label="Diagnosis utama"
            value={draft.primaryDiagnosis}
            onChange={(value) => set('primaryDiagnosis', value)}
          />
          <TextField
            label="Diagnosis tambahan / diagnosis banding"
            value={draft.secondaryDiagnosis}
            onChange={(value) => set('secondaryDiagnosis', value)}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField label="Kode ICD-10" value={draft.icd10} onChange={(value) => set('icd10', value)} placeholder="L70.0" />
            <ChipGroup
              label="Diagnosis kerja / final"
              options={['Kerja', 'Final']}
              value={draft.diagnosisType ? [draft.diagnosisType] : []}
              onChange={(next) => set('diagnosisType', (next[0] as MedicalRecord['diagnosisType']) ?? '')}
              single
            />
          </div>
        </Section>

        <Section letter="H" title="Pemeriksaan penunjang">
          <AreaField
            label="Jenis dan hasil pemeriksaan / interpretasi"
            value={draft.supportExamResults}
            onChange={(value) => set('supportExamResults', value)}
            rows={3}
          />
        </Section>

        <Section letter="I" title="Terapi dan tatalaksana">
          <AreaField
            label="Obat / tindakan — dosis / aturan pakai / jumlah / durasi"
            value={draft.therapy}
            onChange={(value) => set('therapy', value)}
            rows={4}
          />
          <AreaField
            label="Edukasi / anjuran perawatan di rumah"
            value={draft.education}
            onChange={(value) => set('education', value)}
            rows={3}
          />
        </Section>

        <Section letter="J" title="Rencana kontrol dan pengesahan">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <span className="mb-1.5 block text-[12px] font-medium text-ink">Tanggal kontrol</span>
              <DateField
                value={draft.followUpDate || null}
                onChange={(iso) => set('followUpDate', iso ?? '')}
                ariaLabel="Tanggal kontrol"
              />
            </div>
          </div>
          <AreaField
            label="Evaluasi yang direncanakan"
            value={draft.followUpPlan}
            onChange={(value) => set('followUpPlan', value)}
            rows={2}
          />
          {record.updatedAt && (
            <p className="text-[11px] text-muted">
              Terakhir disimpan {new Date(record.updatedAt).toLocaleString('id-ID')}.
            </p>
          )}
        </Section>

        <div ref={printRef} className="print-area print-only">
          <div className="border-b border-border pb-2">
            <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-ink">{CLINIC.name}</p>
            <p className="mt-0.5 text-[10px] text-muted">{CLINIC.address}</p>
            <p className="mt-1 text-[11px] font-semibold tracking-[0.1em] text-ink">REKAM MEDIS RAWAT JALAN</p>
          </div>

          <div className="mt-2 grid grid-cols-2 gap-x-6 text-[11px]">
            <div>
              <p className="text-muted">No. RM</p>
              <p className="font-mono text-ink">{booking.rm ?? '—'}</p>
            </div>
            <div>
              <p className="text-muted">Kode kunjungan</p>
              <p className="font-mono text-ink">{booking.code}</p>
            </div>
            <div>
              <p className="text-muted">Nama pasien</p>
              <p className="text-ink">{booking.name}</p>
            </div>
            <div>
              <p className="text-muted">Tanggal / jam</p>
              <p className="font-mono text-ink">
                {recordDate} · {booking.time}
              </p>
            </div>
          </div>

          <PrintTable
            title="B. Anamnesis"
            rows={[
              ['Keluhan utama', draft.chiefComplaint],
              ['Riwayat sekarang', draft.presentIllness],
              ['Riwayat dahulu', draft.pastHistory],
              ['Riwayat keluarga', draft.familyHistory],
              ['Alergi', draft.allergies],
              ['Obat digunakan', medsText],
            ]}
          />

          <PrintTable
            title="C. Pemeriksaan fisik umum"
            rows={[
              ['Keadaan umum', draft.generalCondition],
              [
                'Kesadaran',
                draft.consciousness === 'Lainnya'
                  ? `Lainnya — ${draft.consciousnessNote}`
                  : draft.consciousness,
              ],
              [
                'Vital signs',
                `TD ${draft.bloodPressure || '—'} mmHg · Nadi ${draft.pulse || '—'} x/menit · Suhu ${draft.temperature || '—'} °C · RR ${draft.respiratoryRate || '—'} x/menit · BB ${draft.weight || '—'} kg · TB ${draft.height || '—'} cm`,
              ],
              ['Catatan', draft.generalNotes],
            ]}
          />

          <PrintTable
            title="D. Pemeriksaan dermatologi — kulit dan adneksa"
            rows={[
              ['Lokasi lesi', draft.lesionLocation],
              ['Jumlah/distribusi', draft.lesionDistribution],
              ['Morfologi', draft.lesionMorphology],
              ['Ukuran/warna/karakter', draft.lesionCharacter],
              ['Deskripsi klinis', draft.skinDescription],
              ['Adneksa', draft.adnexa.join(', ')],
              ['Penunjang', draft.dermSupport.join(', ')],
              ['Peta lokasi lesi', bodyMapText],
            ]}
          />
          <div className="avoid-break mt-2 grid grid-cols-2 gap-3 rounded-sm border border-border p-2">
            <div>
              <p className="text-center text-[9px] uppercase tracking-[0.08em] text-muted">Tampak depan</p>
              <BodyFigure view="depan" value={draft.bodyMap} className="mx-auto h-[200px] w-auto" />
            </div>
            <div>
              <p className="text-center text-[9px] uppercase tracking-[0.08em] text-muted">Tampak belakang</p>
              <BodyFigure view="belakang" value={draft.bodyMap} className="mx-auto h-[200px] w-auto" />
            </div>
          </div>

          <PrintTable
            title="E. Pemeriksaan venereologi"
            rows={[
              ['Riwayat/keluhan', draft.veneralHistory],
              ['Gejala', draft.veneralSymptoms.join(', ')],
              ['Pemeriksaan', draft.genitalExam],
              ['Penunjang', draft.veneralSupport.join(', ')],
              ['Hasil/konseling', draft.veneralResult],
            ]}
          />

          <PrintTable
            title="F. Pemeriksaan estetika"
            rows={[
              ['Tujuan/ekspektasi', draft.aestheticGoals],
              ['Jenis kulit', draft.skinType],
              ['Temuan', draft.aestheticFindings.join(', ')],
              ['Fitzpatrick', draft.fitzpatrick],
              ['Skor/derajat', draft.aestheticScore],
              ['Riwayat tindakan', draft.aestheticHistory],
              ['Foto klinis', draft.clinicalPhoto],
              ['Penilaian/area', draft.aestheticAssessment],
              ['Rencana tindakan', draft.aestheticPlan],
            ]}
          />

          <PrintTable
            title="G. Diagnosis"
            rows={[
              ['Diagnosis utama', draft.primaryDiagnosis],
              ['Tambahan/banding', draft.secondaryDiagnosis],
              ['Kode ICD-10', draft.icd10],
              ['Jenis diagnosis', draft.diagnosisType],
            ]}
          />

          <PrintTable
            title="H. Pemeriksaan penunjang"
            rows={[['Jenis/hasil', draft.supportExamResults]]}
          />

          <PrintTable
            title="I. Terapi dan tatalaksana"
            rows={[
              ['Obat/tindakan', draft.therapy],
              ['Edukasi', draft.education],
            ]}
          />

          <PrintTable
            title="J. Rencana kontrol dan pengesahan"
            rows={[
              [
                'Tanggal kontrol',
                draft.followUpDate
                  ? new Date(`${draft.followUpDate}T00:00:00`).toLocaleDateString('id-ID', {
                      dateStyle: 'long',
                    })
                  : '',
              ],
              ['Evaluasi', draft.followUpPlan],
            ]}
          />

          <div className="mt-6 flex items-end justify-between text-[11px]">
            <p className="text-muted">Dokumen rahasia medis — jaga kerahasiaan dan akses sesuai ketentuan.</p>
            <div className="text-center">
              <p className="text-muted">Pemeriksa</p>
              <div className="mt-8 border-t border-border pt-1 text-ink">{DOCTOR.name}</div>
            </div>
          </div>
        </div>
      </div>
    </Drawer>
  );
}
