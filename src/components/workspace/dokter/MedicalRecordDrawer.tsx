import { useEffect, useState, type ReactNode } from 'react';
import Drawer from '../../ui/react/Drawer';
import BodyMap from './BodyMap';
import type { MedicalRecord } from '../../../stores/clinic';
import type { Booking } from '../../../stores/seed';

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
    <section className="space-y-3 border-t border-border pt-4 first:border-t-0 first:pt-0">
      <div>
        <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
          {letter} · {title}
        </p>
        {hint && <p className="mt-0.5 text-[11px] text-muted">{hint}</p>}
      </div>
      {children}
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

interface Props {
  open: boolean;
  onClose: () => void;
  booking: Booking;
  record: MedicalRecord;
  onSave: (record: MedicalRecord) => void;
}

export default function MedicalRecordDrawer({ open, onClose, booking, record, onSave }: Props) {
  const [draft, setDraft] = useState<MedicalRecord>(record);

  useEffect(() => {
    if (open) setDraft(record);
    // Muat ulang hanya saat drawer dibuka atau pasien berganti.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, booking.code]);

  const set = <K extends keyof MedicalRecord>(key: K, value: MedicalRecord[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));

  return (
    <Drawer
      open={open}
      onClose={onClose}
      eyebrow="Rekam medis rawat jalan"
      title="Formulir Rekam Medis"
      widthClass="sm:w-[640px]"
      footer={
        <button
          type="button"
          onClick={() => onSave(draft)}
          className="h-10 w-full rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
        >
          Simpan Rekam Medis
        </button>
      }
    >
      <div className="space-y-4">
        <div className="rounded-md border border-border bg-surface-alt p-3">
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
            <TextField
              label="Alergi"
              value={draft.allergies}
              onChange={(value) => set('allergies', value)}
              placeholder="Obat / makanan / bahan kontak"
            />
            <TextField
              label="Obat yang sedang digunakan"
              value={draft.currentMeds}
              onChange={(value) => set('currentMeds', value)}
            />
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
            <TextField
              label="Tanggal kontrol"
              type="date"
              value={draft.followUpDate}
              onChange={(value) => set('followUpDate', value)}
            />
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
      </div>
    </Drawer>
  );
}
