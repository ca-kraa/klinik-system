import { formatDateLong } from './date';
import { escapeHtml } from './print';
import { findPatientByRm, type MedicalRecord } from '../stores/clinic';
import { CLINIC, DOCTOR, type Booking, type PastVisit } from '../stores/seed';

export type RecordRow = [label: string, value: string];

export interface RecordSection {
  letter: string;
  title: string;
  rows: RecordRow[];
}

const filled = (value?: string): boolean => !!value && value.trim().length > 0;

const lines = (value?: string): string =>
  filled(value)
    ? value!
        .split('\n')
        .map((line) => escapeHtml(line))
        .join('<br />')
    : '';

// Data obat/terapi bisa tersimpan di daftar item (formulir) atau di teks bebas.
// Gabungkan keduanya agar dokumen riwayat tidak kehilangan isian formulir.
const medicationText = (record: MedicalRecord): string => {
  const rows = (record.currentMedications ?? [])
    .map((item) =>
      [item.name, item.dose, item.frequency, item.notes]
        .map((part) => part?.trim())
        .filter(Boolean)
        .join(' — '),
    )
    .filter(Boolean);
  return [...rows, record.currentMeds].filter(filled).join('; ');
};

const therapyText = (record: MedicalRecord): string => {
  const rows = (record.therapyItems ?? [])
    .map((item) =>
      [item.kind, item.name, item.qty > 0 ? `x${item.qty}` : '', item.instruction]
        .map((part) => part?.trim())
        .filter(Boolean)
        .join(' · '),
    )
    .filter(Boolean);
  return [...rows, record.therapy].filter(filled).join('\n');
};

const photoText = (record: MedicalRecord): string =>
  [record.clinicalPhoto, ...(record.clinicalPhotos ?? [])].filter(filled).join(' · ');

const rowsOf = (pairs: Array<[string, string | undefined]>): RecordRow[] =>
  pairs.filter(([, value]) => filled(value)) as RecordRow[];

export const recordSections = (record: MedicalRecord): RecordSection[] => {
  const sections: RecordSection[] = [
    {
      letter: 'B',
      title: 'ANAMNESIS',
      rows: rowsOf([
        ['Keluhan utama', record.chiefComplaint],
        ['Riwayat penyakit sekarang', record.presentIllness],
        ['Riwayat penyakit dahulu', record.pastHistory],
        ['Riwayat keluarga', record.familyHistory],
        // Alergi wajib selalu tampil, termasuk saat tidak ada riwayat.
        [
          'Alergi',
          filled(record.allergies)
            ? record.allergies
            : 'Tidak ada riwayat alergi tercatat',
        ],
        ['Obat saat ini', medicationText(record)],
      ]),
    },
    {
      letter: 'C',
      title: 'PEMERIKSAAN FISIK',
      rows: rowsOf([
        ['Keadaan umum', record.generalCondition],
        ['Kesadaran', [record.consciousness, record.consciousnessNote].filter(filled).join(' — ')],
        ['Tekanan darah', record.bloodPressure],
        ['Nadi', record.pulse],
        ['Suhu', record.temperature],
        ['Laju napas', record.respiratoryRate],
        ['Berat / tinggi badan', [record.weight, record.height].filter(filled).join(' kg / ')],
        ['Catatan umum', record.generalNotes],
      ]),
    },
    {
      letter: 'D',
      title: 'PEMERIKSAAN DERMATOLOGI',
      rows: rowsOf([
        ['Lokasi lesi', record.lesionLocation],
        ['Distribusi', record.lesionDistribution],
        ['Morfologi', record.lesionMorphology],
        ['Karakter lesi', record.lesionCharacter],
        ['Deskripsi kulit', record.skinDescription],
        ['Adneksa', record.adnexa.join(', ')],
        ['Penunjang dermatologi', record.dermSupport.join(', ')],
      ]),
    },
    {
      letter: 'E',
      title: 'PEMERIKSAAN VENEREOLOGI & ESTETIKA',
      rows: rowsOf([
        ['Riwayat venereologi', record.veneralHistory],
        ['Gejala', record.veneralSymptoms.join(', ')],
        ['Pemeriksaan genital', record.genitalExam],
        ['Penunjang venereologi', record.veneralSupport.join(', ')],
        ['Hasil venereologi', record.veneralResult],
        ['Tujuan estetika', record.aestheticGoals],
        ['Jenis kulit', record.skinType],
        ['Temuan estetika', record.aestheticFindings.join(', ')],
        ['Fitzpatrick', record.fitzpatrick ? `Fitzpatrick ${record.fitzpatrick}` : ''],
        ['Skor estetika', record.aestheticScore],
        ['Riwayat estetika', record.aestheticHistory],
        ['Foto klinis', photoText(record)],
        ['Asesmen estetika', record.aestheticAssessment],
        ['Rencana estetika', record.aestheticPlan],
      ]),
    },
    {
      letter: 'G',
      title: 'DIAGNOSIS',
      rows: rowsOf([
        ['Diagnosis utama', record.primaryDiagnosis],
        ['Diagnosis tambahan / banding', record.secondaryDiagnosis],
        ['Kode ICD-10', record.icd10],
        ['Jenis diagnosis', record.diagnosisType ? `Diagnosis ${record.diagnosisType}` : ''],
      ]),
    },
    {
      letter: 'H',
      title: 'PEMERIKSAAN PENUNJANG',
      rows: rowsOf([['Jenis dan hasil', record.supportExamResults]]),
    },
    {
      letter: 'I',
      title: 'TERAPI DAN TATALAKSANA',
      rows: rowsOf([
        ['Obat / tindakan', therapyText(record)],
        [
          'Resep elektronik',
          record.prescriptionGiven === false ? 'Tidak perlu resep' : record.prescriptionGiven ? 'Resep diberikan' : '',
        ],
        ['Edukasi', record.education],
      ]),
    },
    {
      letter: 'J',
      title: 'RENCANA KONTROL & PENGESAHAN',
      rows: rowsOf([
        ['Tanggal kontrol', record.followUpDate],
        ['Evaluasi', record.followUpPlan],
      ]),
    },
  ];

  return sections.filter((section) => section.rows.length > 0);
};

export const visitSections = (record: MedicalRecord | undefined, visit: PastVisit): RecordSection[] =>
  record
    ? recordSections(record)
    : [
        {
          letter: 'B',
          title: 'RINGKASAN KUNJUNGAN',
          rows: rowsOf([
            ['Diagnosis', visit.diagnosis],
            ['Catatan', visit.note],
          ]),
        },
      ];

const BODY_ZONES: Record<string, [number, number]> = {
  'depan:kepala': [100, 34],
  'depan:leher': [100, 60],
  'depan:dada': [100, 86],
  'depan:perut': [100, 128],
  'depan:genital': [100, 152],
  'depan:lengan-atas-kanan': [58, 96],
  'depan:lengan-bawah-kanan': [45, 150],
  'depan:tangan-kanan': [38, 186],
  'depan:lengan-atas-kiri': [142, 96],
  'depan:lengan-bawah-kiri': [155, 150],
  'depan:tangan-kiri': [162, 186],
  'depan:paha-kanan': [84, 190],
  'depan:tungkai-kanan': [76, 260],
  'depan:kaki-kanan': [72, 300],
  'depan:paha-kiri': [116, 190],
  'depan:tungkai-kiri': [124, 260],
  'depan:kaki-kiri': [128, 300],
  'belakang:kepala': [100, 34],
  'belakang:tengkuk': [100, 60],
  'belakang:punggung-atas': [100, 86],
  'belakang:punggung-bawah': [100, 128],
  'belakang:bokong': [100, 150],
  'belakang:lengan-atas-kanan': [58, 96],
  'belakang:lengan-bawah-kanan': [45, 150],
  'belakang:tangan-kanan': [38, 186],
  'belakang:lengan-atas-kiri': [142, 96],
  'belakang:lengan-bawah-kiri': [155, 150],
  'belakang:tangan-kiri': [162, 186],
  'belakang:paha-kanan': [84, 190],
  'belakang:tungkai-kanan': [76, 260],
  'belakang:kaki-kanan': [72, 300],
  'belakang:paha-kiri': [116, 190],
  'belakang:tungkai-kiri': [124, 260],
  'belakang:kaki-kiri': [128, 300],
};

const BODY_OUTLINE = `
  <g fill="#F1EDE4" stroke="#6B4C35" stroke-width="1.2">
    <circle cx="100" cy="34" r="20" />
    <rect x="92" y="54" width="16" height="12" rx="3" />
    <path d="M64 66 Q100 56 136 66 L130 150 Q100 158 70 150 Z" />
    <path d="M64 68 L48 126 L56 128 L72 78 Z" />
    <path d="M48 126 L56 128 L44 178 L36 176 Z" />
    <circle cx="38" cy="186" r="8" />
    <path d="M136 68 L152 126 L144 128 L128 78 Z" />
    <path d="M152 126 L144 128 L156 178 L164 176 Z" />
    <circle cx="162" cy="186" r="8" />
    <path d="M78 150 L72 226 L86 228 L94 155 Z" />
    <path d="M72 226 L86 228 L80 292 L66 290 Z" />
    <ellipse cx="72" cy="300" rx="12" ry="7" />
    <path d="M122 150 L128 226 L114 228 L106 155 Z" />
    <path d="M128 226 L114 228 L120 292 L134 290 Z" />
    <ellipse cx="128" cy="300" rx="12" ry="7" />
  </g>`;

const bodyFigure = (view: 'depan' | 'belakang', ids: string[]): string => {
  const marks = ids
    .filter((id) => id.startsWith(`${view}:`))
    .map((id) => {
      const point = BODY_ZONES[id];
      if (!point) return '';
      return `<circle cx="${point[0]}" cy="${point[1]}" r="7" fill="#6B4C35" fill-opacity="0.55" stroke="#543B28" stroke-width="1.4" />`;
    })
    .join('');
  return `<svg viewBox="0 0 200 320" role="img" aria-label="Peta lokasi lesi tampak ${view}" class="body-figure">
    ${BODY_OUTLINE}${marks}
  </svg>`;
};

const describeBodyMapIds = (ids: string[]): string =>
  ids
    .map((id) => {
      const [view, zone = ''] = id.split(':');
      return `${view === 'depan' ? 'Depan' : 'Belakang'}: ${zone.replace(/-/g, ' ')}`;
    })
    .join(', ');

const bodyMapBlock = (record: MedicalRecord): string => {
  if (!record.bodyMap || record.bodyMap.length === 0) return '';
  const summary = describeBodyMapIds(record.bodyMap);
  return `
    <div class="section avoid-break">
      <p class="section-title">F. PETA LOKASI LESI</p>
      <div class="body-map">
        <div class="body-map-item">
          ${bodyFigure('depan', record.bodyMap)}
          <p class="body-map-label">TAMPAK DEPAN</p>
        </div>
        <div class="body-map-item">
          ${bodyFigure('belakang', record.bodyMap)}
          <p class="body-map-label">TAMPAK BELAKANG</p>
        </div>
      </div>
      <p class="body-map-summary"><span>Lokasi ditandai:</span> ${escapeHtml(summary || '—')}</p>
    </div>`;
};

const clinicalStyles = `
@page { size: A4; margin: 15mm; }
html, body { background: #fff; color: #0F172A; }
body { margin: 0; padding: 0; font-family: Inter, "Segoe UI", system-ui, -apple-system, sans-serif; font-size: 9.5pt; line-height: 1.4; }
.clinical-doc { width: 100%; color: #0F172A; }
.clinical-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8mm; border-bottom: 3pt double #0F172A; padding-bottom: 2.5mm; }
.clinic-mark { display: flex; gap: 3mm; align-items: flex-start; }
.clinic-logo { width: 12mm; height: 12mm; border: 1pt solid #6B4C35; border-radius: 2mm; color: #6B4C35; display: flex; align-items: center; justify-content: center; font-size: 12pt; font-weight: 700; }
.clinic-name { margin: 0; font-size: 14pt; font-weight: 700; letter-spacing: 0.02em; color: #0F172A; }
.clinic-meta { margin: 0.6mm 0 0; font-size: 8pt; color: #475569; }
.doc-badge { border: 1px solid #B91C1C; background: #FEF2F2; color: #B91C1C; padding: 1.2mm 2mm; font-size: 8.5pt; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; white-space: nowrap; }
.doc-title { margin: 3mm 0 2.5mm; text-align: center; font-size: 12pt; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #0F172A; }
.doc-sub { text-align: center; color: #475569; font-size: 8pt; margin: -1.5mm 0 2.5mm; }
.identity { display: grid; grid-template-columns: 1fr 1fr; gap: 1mm 6mm; border: 1px solid #E2E8F0; background: #F8FAFC; padding: 2.5mm 3mm; margin-bottom: 3mm; break-inside: avoid; }
.identity .row { display: flex; gap: 2mm; font-size: 8.6pt; }
.identity .label { color: #475569; min-width: 26mm; }
.identity .value { color: #0F172A; font-weight: 500; }
.section { margin-top: 3.5mm; break-inside: avoid; page-break-inside: avoid; }
.section-title { margin: 0 0 1.5mm; padding: 1.3mm 2mm; background: #F1F5F9; border-bottom: 1.5px solid #CBD5E1; font-size: 8.6pt; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #0F172A; }
table.rows { width: 100%; border-collapse: collapse; }
table.rows th, table.rows td { border: 0.6pt solid #E2E8F0; padding: 1.2mm 2mm; vertical-align: top; font-size: 8.8pt; text-align: left; }
table.rows tr { break-inside: avoid; page-break-inside: avoid; }
table.rows th { width: 42mm; color: #475569; background: #F8FAFC; font-weight: 600; }
table.rows td { color: #0F172A; }
.mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.body-map { display: grid; grid-template-columns: 1fr 1fr; gap: 4mm; align-items: end; }
.body-map-item { text-align: center; }
.body-figure { height: 58mm; width: auto; }
.body-map-label { margin: 0.5mm 0 0; font-size: 7.5pt; font-weight: 700; letter-spacing: 0.08em; color: #475569; }
.body-map-summary { margin: 1.5mm 0 0; font-size: 8.4pt; color: #0F172A; }
.body-map-summary span { color: #475569; }
.endorse { margin-top: 6mm; display: flex; justify-content: flex-end; break-inside: avoid; }
.endorse-box { width: 62mm; text-align: center; font-size: 8.4pt; color: #475569; }
.endorse-place { margin: 0 0 1mm; }
.signature-image { max-height: 16mm; max-width: 55mm; margin: 0 auto 1mm; }
.signature-space { height: 15mm; }
.endorse-name { margin: 1mm 0 0; font-size: 9pt; font-weight: 700; color: #0F172A; }
.endorse-sip { margin: 0.4mm 0 0; font-size: 8pt; color: #475569; }
.doc-foot { margin-top: 5mm; border-top: 0.6pt solid #E2E8F0; padding-top: 1.5mm; text-align: center; font-size: 8.5pt; color: #64748B; }
@media print {
  .doc-foot { position: fixed; left: 0; right: 0; bottom: 0; margin: 0; background: #fff; }
}
`;

const identityRow = (label: string, value?: string, mono = false): string =>
  `<div class="row"><span class="label">${escapeHtml(label)}</span><span class="value${mono ? ' mono' : ''}">${escapeHtml(value || '—')}</span></div>`;

/** Body HTML dokumen rekam medis; dipakai sama persis oleh pratinjau dan cetak/PDF. */
export const buildVisitRecordBody = (
  booking: Booking,
  visit: PastVisit,
  record: MedicalRecord | undefined,
): string => {
  const sections = visitSections(record, visit);
  const visitDate = booking.date ? formatDateLong(booking.date, 'id') : visit.date;
  const doctorName = DOCTOR.name;
  const patient = booking.rm ? findPatientByRm(booking.rm) : undefined;
  const address = [patient?.address, booking.phone].filter(Boolean).join(' · ');

  return `
    <style>${clinicalStyles}</style>
    <div class="clinical-doc">
      <header class="clinical-head">
        <div class="clinic-mark">
          <div class="clinic-logo" aria-hidden="true">${escapeHtml(
            DOCTOR.initials,
          )}</div>
          <div>
            <p class="clinic-name">${escapeHtml(CLINIC.name)}</p>
            <p class="clinic-meta">${escapeHtml(CLINIC.address)}</p>
            <p class="clinic-meta">WhatsApp ${escapeHtml(CLINIC.whatsapp)} · ${escapeHtml(
              CLINIC.hours,
            )} WIB</p>
          </div>
        </div>
        <div class="doc-badge">Dokumen Rahasia Medis</div>
      </header>
      <p class="doc-title">REKAM MEDIS RAWAT JALAN</p>
      <p class="doc-sub">${escapeHtml(visit.code ?? booking.code)} · ${escapeHtml(visitDate)}</p>

      <div class="identity">
        <div>
          ${identityRow('No. RM', booking.rm, true)}
          ${identityRow('Nama Pasien', booking.name)}
          ${identityRow('NIK', booking.nik, true)}
          ${identityRow(
            'Tanggal Lahir / Umur',
            [booking.dob, booking.age ? `${booking.age} tahun` : ''].filter(Boolean).join(' / '),
          )}
          ${identityRow('Jenis Kelamin', booking.gender)}
          ${identityRow('Alamat / No. HP', address, false)}
        </div>
        <div>
          ${identityRow('Kode Kunjungan', visit.code ?? booking.code, true)}
          ${identityRow('Tanggal & Jam', `${visitDate} · ${booking.time} WIB`)}
          ${identityRow('Poli / Layanan', booking.category)}
          ${identityRow('Dokter Pemeriksa', doctorName)}
        </div>
      </div>

      ${sections
        .map(
          (section) => `
            <div class="section">
              <p class="section-title">${escapeHtml(section.letter)}. ${escapeHtml(section.title)}</p>
              <table class="rows">
                <tbody>
                  ${section.rows
                    .map(
                      ([label, value]) =>
                        `<tr><th>${escapeHtml(label)}</th><td>${lines(value)}</td></tr>`,
                    )
                    .join('')}
                </tbody>
              </table>
            </div>`,
        )
        .join('')}

      ${record ? bodyMapBlock(record) : ''}

      <div class="endorse">
        <div class="endorse-box">
          <p class="endorse-place">Jakarta, ${escapeHtml(visitDate)}</p>
          ${
            record?.signature?.startsWith('data:image')
              ? `<img class="signature-image" src="${escapeHtml(record.signature)}" alt="Tanda tangan dokter" />`
              : '<div class="signature-space"></div>'
          }
          <p class="endorse-name">${escapeHtml(doctorName)}</p>
          <p class="endorse-sip">${escapeHtml(DOCTOR.sip ?? '')}</p>
        </div>
      </div>

      <p class="doc-foot">
        Dokumen rahasia medis — jaga kerahasiaan dan akses sesuai ketentuan.
      </p>
    </div>
  `;
};
