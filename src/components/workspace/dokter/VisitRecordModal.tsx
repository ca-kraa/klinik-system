import { Fragment, useEffect } from 'react';
import { Eye, Printer, X } from 'lucide-react';
import { formatDateLong } from '../../../lib/date';
import { documentHead, escapeHtml, printDocument, viewDocument } from '../../../lib/print';
import type { MedicalRecord } from '../../../stores/clinic';
import { DOCTOR, type Booking, type PastVisit } from '../../../stores/seed';

interface VisitRecordModalProps {
  open: boolean;
  onClose: () => void;
  booking: Booking;
  visit: PastVisit;
  record?: MedicalRecord;
}

type Row = [label: string, value: string];

interface Section {
  title: string;
  rows: Row[];
}

const filled = (value?: string): boolean => !!value && value.trim().length > 0;

const recordSections = (record: MedicalRecord): Section[] => {
  const sections: Section[] = [
    {
      title: 'Anamnesis',
      rows: [
        ['Keluhan utama', record.chiefComplaint],
        ['Riwayat penyakit sekarang', record.presentIllness],
        ['Riwayat penyakit dahulu', record.pastHistory],
        ['Riwayat keluarga', record.familyHistory],
        ['Alergi', record.allergies],
        ['Obat saat ini', record.currentMeds],
      ],
    },
    {
      title: 'Pemeriksaan fisik umum',
      rows: [
        ['Keadaan umum', record.generalCondition],
        ['Kesadaran', [record.consciousness, record.consciousnessNote].filter(filled).join(' — ')],
        ['Tekanan darah', record.bloodPressure],
        ['Nadi', record.pulse],
        ['Suhu', record.temperature],
        ['Laju napas', record.respiratoryRate],
        ['Berat / tinggi badan', [record.weight, record.height].filter(filled).join(' kg / ')],
        ['Catatan umum', record.generalNotes],
      ],
    },
    {
      title: 'Pemeriksaan dermatologi',
      rows: [
        ['Lokasi lesi', record.lesionLocation],
        ['Distribusi', record.lesionDistribution],
        ['Morfologi', record.lesionMorphology],
        ['Karakter lesi', record.lesionCharacter],
        ['Deskripsi kulit', record.skinDescription],
        ['Adneksa', record.adnexa.join(', ')],
        ['Penunjang dermatologi', record.dermSupport.join(', ')],
        ['Body map', record.bodyMap.join(', ')],
      ],
    },
    {
      title: 'Pemeriksaan venereologi',
      rows: [
        ['Riwayat', record.veneralHistory],
        ['Gejala', record.veneralSymptoms.join(', ')],
        ['Pemeriksaan genital', record.genitalExam],
        ['Penunjang', record.veneralSupport.join(', ')],
        ['Hasil', record.veneralResult],
      ],
    },
    {
      title: 'Estetika',
      rows: [
        ['Tujuan pasien', record.aestheticGoals],
        ['Jenis kulit', record.skinType],
        ['Temuan', record.aestheticFindings.join(', ')],
        ['Fitzpatrick', record.fitzpatrick ? `Fitzpatrick ${record.fitzpatrick}` : ''],
        ['Skor estetika', record.aestheticScore],
        ['Riwayat estetika', record.aestheticHistory],
        ['Foto klinis', record.clinicalPhoto],
        ['Asesmen', record.aestheticAssessment],
        ['Rencana', record.aestheticPlan],
      ],
    },
    {
      title: 'Diagnosis',
      rows: [
        ['Diagnosis utama', record.primaryDiagnosis],
        ['Diagnosis sekunder', record.secondaryDiagnosis],
        ['Kode ICD-10', record.icd10],
        ['Jenis diagnosis', record.diagnosisType],
      ],
    },
    {
      title: 'Pemeriksaan penunjang',
      rows: [['Jenis dan hasil', record.supportExamResults]],
    },
    {
      title: 'Terapi & tatalaksana',
      rows: [
        ['Obat / tindakan', record.therapy],
        ['Edukasi', record.education],
      ],
    },
    {
      title: 'Rencana kontrol',
      rows: [
        ['Tanggal kontrol', record.followUpDate],
        ['Evaluasi', record.followUpPlan],
      ],
    },
  ];

  return sections
    .map((section) => ({
      title: section.title,
      rows: section.rows.filter(([, value]) => filled(value)) as Row[],
    }))
    .filter((section) => section.rows.length > 0);
};

function RecordsTable({ sections }: { sections: Section[] }) {
  return (
    <table className="w-full border-collapse text-left text-[12px]">
      <tbody>
        {sections.map((section) => (
          <Fragment key={section.title}>
            <tr>
              <th
                colSpan={2}
                className="border border-border bg-surface-alt px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted"
              >
                {section.title}
              </th>
            </tr>
            {section.rows.map(([label, value]) => (
              <tr key={`${section.title}-${label}`} className="align-top">
                <th className="w-[130px] border border-border bg-surface px-2.5 py-2 text-[11px] font-medium text-muted">
                  {label}
                </th>
                <td className="border border-border px-2.5 py-2 text-[12px] leading-relaxed text-ink">{value}</td>
              </tr>
            ))}
          </Fragment>
        ))}
      </tbody>
    </table>
  );
}

export default function VisitRecordModal({ open, onClose, booking, visit, record }: VisitRecordModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  if (!open) return null;

  const sections: Section[] = record
    ? recordSections(record)
    : [
        {
          title: 'Ringkasan kunjungan',
          rows: [
            ['Diagnosis', visit.diagnosis],
            ['Catatan', visit.note],
          ] as Row[],
        },
      ];

  const buildBody = () => `
      ${documentHead('Rekam Medis Rawat Jalan', visit.code ?? booking.code, formatDateLong(booking.date ?? '', 'id'))}
      <div class="section">
        <table class="sheet">
          <thead>
            <tr><th colspan="2">Identitas pasien</th></tr>
          </thead>
          <tbody>
            <tr><th class="label">Nama pasien</th><td>${escapeHtml(booking.name)}</td></tr>
            <tr><th class="label">No. RM</th><td class="mono">${escapeHtml(booking.rm ?? '—')}</td></tr>
            <tr><th class="label">No. HP</th><td class="mono">${escapeHtml(booking.phone)}</td></tr>
            <tr><th class="label">Tanggal kunjungan</th><td>${escapeHtml(visit.date)}</td></tr>
            <tr><th class="label">Dokter</th><td>${escapeHtml(DOCTOR.name)}</td></tr>
          </tbody>
        </table>
      </div>
      <div class="section">
        ${sections
          .map(
            (section) => `
              <p class="section-title">${escapeHtml(section.title)}</p>
              <table class="sheet">
                <tbody>
                  ${section.rows
                    .map(
                      ([label, value]) =>
                        `<tr><th class="label">${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`,
                    )
                    .join('')}
                </tbody>
              </table>`,
          )
          .join('<div style="height:3mm"></div>')}
      </div>
      <div class="sign">
        <div class="box">
          <p>Pasien / Keluarga</p>
          <p class="line">${escapeHtml(booking.name)}</p>
        </div>
        <div class="box">
          <p>Dokter Pemeriksa</p>
          <p class="line">${escapeHtml(DOCTOR.name)}</p>
        </div>
      </div>
      <p class="foot">
        Dokumen ini dihasilkan dari rekam medis elektronik ${escapeHtml(booking.code)} dan bersifat rahasia.
        Simpan sebagai bukti kunjungan.
      </p>
    `;

  const print = () => {
    printDocument(`Rekam Medis — ${booking.name}`, buildBody(), '', onClose);
  };

  const view = () => {
    viewDocument(`Rekam Medis — ${booking.name}`, buildBody());
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <div className="anim-fade absolute inset-0 bg-ink/30" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Rekam medis kunjungan"
        className="anim-scale relative flex max-h-[88vh] w-full max-w-[720px] flex-col rounded-md border border-border bg-surface shadow-hairline"
      >
        <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
              Rekam medis kunjungan
            </p>
            <h2 className="mt-0.5 text-[16px] font-semibold text-ink">{booking.name}</h2>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] tabular-nums text-muted">
              <span>{visit.code ?? booking.code}</span>
              <span aria-hidden="true">·</span>
              <span>{booking.rm ?? '—'}</span>
              <span aria-hidden="true">·</span>
              <span>{visit.date}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={print}
            aria-label="Cetak rekam medis"
            title="Cetak rekam medis"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border border-border text-muted hover:bg-surface-alt hover:text-ink focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
          >
            <Printer size={14} strokeWidth={1.7} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup rekam medis"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border border-border text-muted hover:bg-surface-alt hover:text-ink focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
          >
            <X size={14} strokeWidth={1.7} aria-hidden="true" />
          </button>
        </div>

        <div className="scroll-slim flex-1 overflow-y-auto px-5 py-4">
          <div className="grid gap-x-4 gap-y-1 rounded-sm border border-border bg-surface-alt p-3 text-[11px] sm:grid-cols-2">
            <p className="text-muted">
              Pasien <span className="text-ink">{booking.name}</span>
            </p>
            <p className="text-muted">
              No. RM <span className="font-mono tabular-nums text-ink">{booking.rm ?? '—'}</span>
            </p>
            <p className="text-muted">
              No. HP <span className="font-mono tabular-nums text-ink">{booking.phone}</span>
            </p>
            <p className="text-muted">
              Dokter <span className="text-ink">{DOCTOR.name}</span>
            </p>
          </div>

          {record ? (
            <div className="mt-3">
              <RecordsTable sections={sections} />
            </div>
          ) : (
            <div className="mt-3">
              <RecordsTable sections={sections} />
              <p className="mt-2 text-[11px] leading-relaxed text-muted">
                Arsip ini berasal dari data kunjungan lama; formulir rekam medis lengkap belum tersimpan.
              </p>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-5 py-4">
          <p className="text-[10px] leading-relaxed text-muted">
            Bisa dilihat dan dicetak sebagai bukti rekam medis.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
            >
              Tutup
            </button>
            <button
              type="button"
              onClick={view}
              className="inline-flex h-9 items-center gap-1.5 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
            >
              <Eye size={13} strokeWidth={1.8} aria-hidden="true" />
              Lihat
            </button>
            <button
              type="button"
              onClick={print}
              className="inline-flex h-9 items-center gap-1.5 rounded-sm border border-brand bg-brand px-3 text-[12px] font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
            >
              <Printer size={13} strokeWidth={1.8} aria-hidden="true" />
              Cetak Rekam Medis
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
