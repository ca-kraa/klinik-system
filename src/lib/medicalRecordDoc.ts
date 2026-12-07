import { formatDateLong } from './date';
import { documentHead, escapeHtml } from './print';
import type { MedicalRecord } from '../stores/clinic';
import { DOCTOR, type Booking, type PastVisit } from '../stores/seed';

export type RecordRow = [label: string, value: string];

export interface RecordSection {
  title: string;
  rows: RecordRow[];
}

const filled = (value?: string): boolean => !!value && value.trim().length > 0;

// Data obat/terapi bisa tersimpan di daftar item (formulir) atau di teks bebas.
// Gabungkan keduanya agar dokumen riwayat tidak kehilangan isian formulir.
const medicationText = (record: MedicalRecord): string => {
  const lines = (record.currentMedications ?? [])
    .map((item) =>
      [item.name, item.dose, item.frequency, item.notes]
        .map((part) => part?.trim())
        .filter(Boolean)
        .join(' — '),
    )
    .filter(Boolean);
  return [...lines, record.currentMeds].filter(filled).join('; ');
};

const therapyText = (record: MedicalRecord): string => {
  const lines = (record.therapyItems ?? [])
    .map((item) =>
      [item.kind, item.name, item.qty > 0 ? `x${item.qty}` : '', item.instruction]
        .map((part) => part?.trim())
        .filter(Boolean)
        .join(' · '),
    )
    .filter(Boolean);
  return [...lines, record.therapy].filter(filled).join('\n');
};

const photoText = (record: MedicalRecord): string =>
  [record.clinicalPhoto, ...(record.clinicalPhotos ?? [])].filter(filled).join(' · ');

export const recordSections = (record: MedicalRecord): RecordSection[] => {
  const sections: RecordSection[] = [
    {
      title: 'Anamnesis',
      rows: [
        ['Keluhan utama', record.chiefComplaint],
        ['Riwayat penyakit sekarang', record.presentIllness],
        ['Riwayat penyakit dahulu', record.pastHistory],
        ['Riwayat keluarga', record.familyHistory],
        ['Alergi', record.allergies],
        ['Obat saat ini', medicationText(record)],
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
        ['Foto klinis', photoText(record)],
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
        ['Obat / tindakan', therapyText(record)],
        ['Resep elektronik', record.prescriptionGiven === false ? 'Tidak perlu resep' : ''],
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
      rows: section.rows.filter(([, value]) => filled(value)) as RecordRow[],
    }))
    .filter((section) => section.rows.length > 0);
};

export const visitSections = (record: MedicalRecord | undefined, visit: PastVisit): RecordSection[] =>
  record
    ? recordSections(record)
    : [
        {
          title: 'Ringkasan kunjungan',
          rows: [
            ['Diagnosis', visit.diagnosis],
            ['Catatan', visit.note],
          ] as RecordRow[],
        },
      ];

/** HTML read-only untuk tab rekam medis. Hanya teks, tanpa input yang bisa diubah. */
export const buildVisitRecordBody = (
  booking: Booking,
  visit: PastVisit,
  record: MedicalRecord | undefined,
): string => {
  const sections = visitSections(record, visit);
  return `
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
        Dokumen bersifat read-only; simpan sebagai bukti kunjungan.
      </p>
    `;
};
