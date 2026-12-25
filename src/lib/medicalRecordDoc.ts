import { escapeHtml } from './escapeHtml.ts';
import { BRAND_LOGO_DATA_URI } from './brandLogo.ts';
import { ageDetail } from './format.ts';
import { CLINIC, DOCTOR, currentSip } from './clinicConfig.ts';
import type { MedicalRecord } from '../stores/clinic.ts';
import type { Booking, PastVisit, Patient } from '../stores/seed.ts';
import {
  BODY_OUTLINE,
  BODY_VIEW_ZONES,
  bodyMapGroups,
  bodyZoneLabel,
  type BodyView,
  type BodyZoneShape,
} from './bodyMap.ts';

export type RecordRow = [label: string, value: string];

export interface RecordSection {
  letter: string;
  title: string;
  rows: RecordRow[];
  /** Bagian dengan tata letak grid dua kolom (mis. tanda vital). */
  grid?: boolean;
}

const filled = (value?: string): boolean => !!value && value.trim().length > 0;

/** Tanggal ISO (YYYY-MM-DD) menjadi DD-MM-YYYY; nilai non-ISO dibiarkan. */
const formatDmyDate = (iso: string): string => {
  const value = String(iso ?? '');
  return /^\d{4}-\d{2}-\d{2}/.test(value)
    ? `${value.slice(8, 10)}-${value.slice(5, 7)}-${value.slice(0, 4)}`
    : value;
};

const lines = (value?: string): string =>
  filled(value)
    ? value!
        .split('\n')
        .map((line) => escapeHtml(line))
        .join('<br />')
    : '';

/** Alergi/alamat panjang dirangkum satu baris agar tidak memakan tinggi dokumen. */
const compactList = (value: string): string =>
  value
    .split(/[\n;·]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .join(', ');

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

const isImageSource = (value?: string): boolean =>
  Boolean(value && (/^data:image\//i.test(value) || /^https?:\/\//i.test(value) || value.startsWith('/api/media/')));

const photoText = (record: MedicalRecord): string => {
  const photoCount = (record.clinicalPhotos ?? []).filter((value) => isImageSource(value)).length;
  if (photoCount > 0) return photoCount > 1 ? `Ada (${photoCount} foto)` : 'Ada';
  return filled(record.clinicalPhoto) ? record.clinicalPhoto : '';
};

const clinicalPhotosOf = (record: MedicalRecord): Array<{ src: string; caption: string }> => {
  const sources = record.clinicalPhotos ?? [];
  return sources
    .map((src, index) => ({
      src,
      caption: record.clinicalPhotoNames?.[index]?.trim() || `Foto klinis ${index + 1}`,
    }))
    .filter((photo) => isImageSource(photo.src));
};

const photoGridBlock = (record: MedicalRecord): string => {
  const photos = clinicalPhotosOf(record);
  if (photos.length === 0) return '';
  const columns = photos.length <= 2 ? 2 : 3;
  return `
    <div class="section photo-section">
      <p class="section-title">LAMPIRAN FOTO KLINIS</p>
      <div class="photo-grid" style="grid-template-columns:repeat(${columns},minmax(0,1fr))">
        ${photos
          .map(
            (photo, index) => `<figure class="photo-item">
              <img class="photo-image" src="${escapeHtml(photo.src)}" alt="${escapeHtml(photo.caption || `Foto klinis ${index + 1}`)}" />
              <figcaption class="photo-caption">${escapeHtml(photo.caption || `Foto klinis ${index + 1}`)}</figcaption>
            </figure>`,
          )
          .join('')}
      </div>
    </div>`;
};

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
            ? compactList(record.allergies)
            : 'Tidak ada riwayat alergi tercatat',
        ],
        ['Obat saat ini', medicationText(record)],
      ]),
    },
    {
      letter: 'C',
      title: 'PEMERIKSAAN FISIK',
      grid: true,
      // Delapan field selalu tampil supaya grid 2 kolom x 4 baris tetap rapi;
      // field kosong ditandai "—" alih-alih menghilang dan menggeser sel lain.
      rows: (
        [
          ['Keadaan umum', record.generalCondition],
          ['Kesadaran', [record.consciousness, record.consciousnessNote].filter(filled).join(' — ')],
          ['Tekanan darah', record.bloodPressure],
          ['Nadi', record.pulse],
          ['Suhu', record.temperature],
          ['Laju napas', record.respiratoryRate],
          ['Berat / tinggi badan', [record.weight, record.height].filter(filled).join(' kg / ')],
          ['Catatan umum', record.generalNotes],
        ] as Array<[string, string | undefined]>
      ).map(([label, value]) => [label, filled(value) ? value! : '—'] as RecordRow),
    },
    {
      letter: 'D',
      title: 'PEMERIKSAAN DERMATOLOGI',
      rows: rowsOf([
        ['Lokasi lesi', record.lesionLocation],
        ['Distribusi', record.lesionDistribution],
        ['Bentuk dan Susunan', record.lesionMorphology],
        ['Batas Lesi', record.lesionCharacter],
        ['Efloresensi', record.skinDescription],
        ['Adneksa', record.adnexa.join(', ')],
        ['Penunjang dermatologi', record.dermSupport.join(', ')],
      ]),
    },
    {
      letter: 'E',
      title: 'PEMERIKSAAN VENEREOLOGI',
      rows: rowsOf([
        ['Riwayat venereologi', record.veneralHistory],
        ['Gejala', record.veneralSymptoms.join(', ')],
        ['Pemeriksaan genital', record.genitalExam],
        ['Penunjang venereologi', record.veneralSupport.join(', ')],
        ['Hasil venereologi', record.veneralResult],
      ]),
    },
    {
      letter: 'F',
      title: 'PEMERIKSAAN ESTETIKA',
      rows: rowsOf([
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
          record.prescriptionGiven === false
            ? 'Tidak perlu resep'
            : record.prescriptionGiven
              ? 'Resep diberikan'
              : '',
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

// ---------------------------------------------------------------------------
// Peta lokasi lesi (inline SVG; sumber geometri sama dengan Body Map web)
// ---------------------------------------------------------------------------

const BODY_OFFSET_X = 80;
const FIGURE_WIDTH = 360;
const FIGURE_HEIGHT = 330;
const SELECTED_FILL = '#C8B6A6';
const UNSELECTED_FILL = '#FFFFFF';
const ZONE_STROKE = '#D6CCC2';
const SELECTED_STROKE = '#5C4033';
const CALLOUT_COLOR = '#5C4033';
const CALLOUT_DOT = '#8B3A2B';

const shapeMarkup = (
  shape: BodyZoneShape,
  fill: string,
  stroke: string,
  strokeWidth = 1.2,
): string => {
  const attrs = Object.entries(shape.attrs)
    .map(([key, value]) => `${key}="${value}"`)
    .join(' ');
  return `<${shape.element} ${attrs} fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}" />`;
};

interface CalloutLabel {
  text: string;
  point: [number, number];
  side: 'left' | 'right';
  y: number;
}

const layoutLabels = (labels: CalloutLabel[]): CalloutLabel[] => {
  const gap = 15;
  const minY = 12;
  const maxY = FIGURE_HEIGHT - 10;
  const sides: Array<'left' | 'right'> = ['left', 'right'];
  const placed: CalloutLabel[] = [];

  sides.forEach((side) => {
    const group = labels
      .filter((label) => label.side === side)
      .sort((a, b) => a.point[1] - b.point[1]);
    let cursor = minY;
    group.forEach((label) => {
      const y = Math.max(label.point[1], cursor);
      placed.push({ ...label, y });
      cursor = y + gap;
    });
    const overflow = placed
      .filter((label) => label.side === side)
      .reduce((max, label) => Math.max(max, label.y - maxY), 0);
    if (overflow > 0) {
      placed.forEach((label) => {
        if (label.side === side) label.y -= overflow;
      });
    }
  });

  return placed;
};

const figureMarkup = (view: BodyView, ids: string[]): string => {
  const zones = BODY_VIEW_ZONES[view];
  const marks = zones.map((shape) => {
    const selected = !!shape.id && ids.includes(shape.id);
    return shapeMarkup(
      shape,
      selected ? SELECTED_FILL : UNSELECTED_FILL,
      selected ? SELECTED_STROKE : ZONE_STROKE,
      selected ? 1.6 : 1,
    );
  });

  const labels: CalloutLabel[] = zones
    .filter((shape) => shape.id && ids.includes(shape.id))
    .map((shape) => {
      const [x, y] = shape.point ?? [100, 160];
      return {
        text: bodyZoneLabel(shape.id!),
        point: [x + BODY_OFFSET_X, y] as [number, number],
        side: x < 100 ? ('left' as const) : ('right' as const),
        y,
      };
    });

  const callouts = layoutLabels(labels)
    .map((label) => {
      const edgeX = label.side === 'left' ? 112 : 248;
      const textX = label.side === 'left' ? 108 : 252;
      const anchor = label.side === 'left' ? 'end' : 'start';
      const [px, py] = label.point;
      return `<g class="callout">
        <polyline points="${px},${py} ${edgeX},${py} ${edgeX},${label.y}" fill="none" stroke="${CALLOUT_COLOR}" stroke-width="0.9" />
        <circle cx="${px}" cy="${py}" r="2.2" fill="${CALLOUT_DOT}" />
        <text x="${textX}" y="${label.y + 2.6}" text-anchor="${anchor}" font-size="9" fill="#2C221B">${escapeHtml(label.text)}</text>
      </g>`;
    })
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="80mm" height="73mm" viewBox="0 0 ${FIGURE_WIDTH} ${FIGURE_HEIGHT}" role="img" aria-label="Peta lokasi lesi tampak ${view}" class="body-figure">
    <g transform="translate(${BODY_OFFSET_X} 0)">
      <g fill="${UNSELECTED_FILL}" stroke="${ZONE_STROKE}" stroke-width="1.2">
        ${BODY_OUTLINE.map((shape) => shapeMarkup(shape, UNSELECTED_FILL, ZONE_STROKE)).join('')}
      </g>
      <g>${marks.join('')}</g>
    </g>
    ${callouts}
  </svg>`;
};

const bodyMapBlock = (record: MedicalRecord): string => {
  const ids = record.bodyMap ?? [];
  const groups = bodyMapGroups(ids);
  const pills = groups
    .map((group) => `<span class="location-pill">${escapeHtml(group.label)}</span>`)
    .join('');
  return `
    <div class="section avoid-break body-map-section">
      <p class="section-title">F. PETA LOKASI LESI</p>
      <table class="body-map">
        <tbody>
          <tr>
            <td class="body-map-item">
              ${figureMarkup('depan', ids)}
              <p class="body-map-label">TAMPAK DEPAN</p>
            </td>
            <td class="body-map-item">
              ${figureMarkup('belakang', ids)}
              <p class="body-map-label">TAMPAK BELAKANG</p>
            </td>
          </tr>
        </tbody>
      </table>
      <p class="body-map-summary">
        ${
          ids.length === 0
            ? 'Tidak ada lokasi lesi ditandai.'
            : `<span>Lokasi ditandai:</span> ${pills}`
        }
      </p>
    </div>`;
};

export const medicalRecordStyles = `
@page { size: A4; margin: 15mm 15mm 18mm; }
html, body { background: #fff; color: #2C221B; }
body { margin: 0; padding: 0; font-family: Inter, "Segoe UI", system-ui, -apple-system, sans-serif; font-size: 9.5pt; line-height: 1.4; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.clinical-doc { width: 100%; color: #2C221B; }
.clinical-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 6mm; border-bottom: 2pt solid #4A3525; padding-bottom: 2.5mm; }
.clinic-mark { display: flex; gap: 3mm; align-items: flex-start; min-width: 0; }
.clinic-logo { width: 16mm; height: 16mm; object-fit: contain; flex-shrink: 0; display: block; }
.clinic-name { margin: 0; font-size: 14pt; font-weight: 700; letter-spacing: 0.02em; color: #4A3525; }
.clinic-meta { margin: 0.6mm 0 0; font-size: 8pt; color: #6E5D4F; }
.doc-title { margin: 3mm 0 2.5mm; text-align: center; font-size: 12pt; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #4A3525; }
.header-blocks { display: grid; grid-template-columns: 1.25fr 1fr 1.25fr 1.35fr; gap: 2mm; margin-bottom: 3mm; break-inside: avoid; page-break-inside: avoid; }
.header-block { border: 1px solid #E6DDD0; background: #FAF7F2; padding: 1.6mm 2mm; min-width: 0; }
.header-block.secret { border-color: #DC2626; background: #FEF2F2; display: flex; align-items: center; justify-content: center; }
.header-block-label { display: block; margin: 0 0 0.7mm; font-size: 6.6pt; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: #6E5D4F; }
.header-block.secret .header-block-label { margin: 0; font-size: 8.4pt; font-weight: 700; letter-spacing: 0.05em; color: #991B1B; }
.header-block-value { display: block; font-size: 8.4pt; font-weight: 700; color: #2C221B; overflow-wrap: anywhere; }
.header-block.secret .header-block-value { color: #991B1B; letter-spacing: 0.05em; text-transform: uppercase; }
.identity-table { width: 100%; border-collapse: collapse; table-layout: fixed; border: 1px solid #E6DDD0; background: #FAF7F2; margin-bottom: 3mm; break-inside: avoid; page-break-inside: avoid; }
.identity-table th, .identity-table td { padding: 1.2mm 2mm; vertical-align: top; text-align: left; font-size: 8.6pt; }
.identity-table th { width: 20%; color: #6E5D4F; font-weight: 600; }
.identity-table td { width: 30%; color: #2C221B; font-weight: 500; overflow-wrap: anywhere; }
.identity-table tr { break-inside: avoid; page-break-inside: avoid; }
.identity-table .nowrap { white-space: nowrap; }
.section { margin-top: 3.5mm; break-inside: avoid; page-break-inside: avoid; }
.section-title { margin: 0 0 1.5mm; padding: 1.4mm 2mm; background: #F5EFE6; border: 1px solid #E6DDD0; border-bottom: 1.5px solid #4A3525; font-size: 8.6pt; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #4A3525; }
table.rows { width: 100%; border-collapse: collapse; }
table.rows th, table.rows td { border: 0.6pt solid #E6DDD0; padding: 1.2mm 2mm; vertical-align: top; font-size: 8.8pt; text-align: left; }
table.rows tr { break-inside: avoid; page-break-inside: avoid; }
table.rows th { width: 46mm; color: #6E5D4F; background: #FAF7F2; font-weight: 600; }
table.rows th, table.rows td { overflow-wrap: anywhere; }
table.rows td { color: #2C221B; }
table.rows.vital-grid { table-layout: fixed; }
table.rows.vital-grid { table-layout: fixed; }
table.rows.vital-grid th { width: 22%; white-space: normal; }
table.rows.vital-grid td { width: 28%; overflow-wrap: anywhere; }
.mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.body-map-section { break-inside: avoid; page-break-inside: avoid; }
.section-title { break-after: avoid; page-break-after: avoid; }
.body-map { break-before: avoid; page-break-before: avoid; }
* { box-sizing: border-box; }
.body-map { width: 100%; border-collapse: collapse; table-layout: fixed; background: #FAF7F2; border: 1px solid #E6DDD0; break-inside: avoid; page-break-inside: avoid; }
.body-map td { width: 50%; padding: 3mm 2mm 2mm; text-align: center; vertical-align: bottom; }
.body-map-item { text-align: center; break-inside: avoid; page-break-inside: avoid; }
.body-figure { height: 74mm; width: auto; max-width: 100%; }
.body-figure text { font-family: Inter, "Segoe UI", system-ui, -apple-system, sans-serif; }
.body-map-label { margin: 0.8mm 0 0; font-size: 7.5pt; font-weight: 700; letter-spacing: 0.08em; color: #6E5D4F; }
.body-map-summary { margin: 2mm 0 0; font-size: 8.4pt; color: #2C221B; display: flex; flex-wrap: wrap; align-items: center; gap: 1.2mm; }
.body-map-summary span { color: #6E5D4F; }
.location-pill { display: inline-block; border: 1px solid #E6DDD0; background: #F5EFE6; color: #4A3525; border-radius: 1mm; padding: 0.4mm 1.6mm; font-size: 7.8pt; }
.endorse { margin-top: 6mm; display: flex; justify-content: flex-end; break-inside: avoid; }
.endorse-box { width: 62mm; text-align: center; font-size: 8.4pt; color: #6E5D4F; }
.endorse-place { margin: 0 0 1mm; }
.signature-image { display: block; width: auto; height: auto; max-height: 52px; max-width: 152px; margin: 0 auto 4px; object-fit: contain; }
.signature-space { height: 52px; }
.photo-section { break-inside: auto; page-break-inside: auto; }
.photo-grid { display: grid; gap: 2mm; margin-top: 2mm; align-items: start; }
.photo-item { margin: 0; border: 1px solid #E6DDD0; border-radius: 1mm; background: #FAF7F2; padding: 1.2mm; break-inside: avoid; page-break-inside: avoid; }
.photo-image { display: block; width: 100%; height: 34mm; object-fit: contain; border-radius: 0.8mm; background: #F5EFE6; }
.photo-caption { margin-top: 0.8mm; font-size: 7.2pt; font-weight: 500; color: #6E5D4F; text-align: center; overflow-wrap: anywhere; }
.endorse-name { margin: 1mm 0 0; font-size: 9pt; font-weight: 700; color: #2C221B; }
.endorse-sip { margin: 0.4mm 0 0; font-size: 8pt; color: #6E5D4F; }
.doc-foot { margin-top: 5mm; border-top: 0.6pt solid #E6DDD0; padding-top: 1.5mm; text-align: center; font-size: 8pt; color: #6E5D4F; break-inside: avoid; page-break-inside: avoid; }
@media screen {
  .photo-item { cursor: zoom-in; transition: transform 150ms ease-out; }
  .photo-item:hover { transform: scale(1.02); }
  .photo-item:focus-visible { outline: 2px solid #6B4C35; outline-offset: 2px; }
}
@media print {
  .clinical-head, .header-blocks, .identity-table, .section, .body-map-section, .photo-item, .endorse, .doc-foot { break-inside: avoid; page-break-inside: avoid; }
  .photo-section { break-inside: auto; page-break-inside: auto; }
  .photo-item { break-inside: avoid; page-break-inside: avoid; }
  .section-title { break-after: avoid; page-break-after: avoid; }
  .photo-caption { break-before: avoid; page-break-before: avoid; }
  table.rows tr, .identity-table tr { break-inside: avoid; page-break-inside: avoid; }
  .body-map { break-before: avoid; page-break-before: avoid; }
  .doc-foot { display: none; }
}
`;

const identityCell = (label: string, value?: string, mono = false): string =>
  `<th>${escapeHtml(label)}</th><td class="${mono ? 'mono nowrap' : ''}">${escapeHtml(value || '—')}</td>`;

/** Pasangan field grid 2 kolom; memakai tabel agar aman saat dicetak dan di-PDF. */
const vitalRows = (rows: RecordRow[]): string => {
  const result: string[] = [];
  for (let index = 0; index < rows.length; index += 2) {
    const [leftLabel, leftValue] = rows[index];
    const right = rows[index + 1];
    const rightLabel = right?.[0] ?? '';
    const rightValue = right?.[1] ?? '';
    result.push(
      `<tr><th>${escapeHtml(leftLabel)}</th><td>${lines(leftValue)}</td><th>${escapeHtml(rightLabel)}</th><td>${lines(rightValue)}</td></tr>`,
    );
  }
  return result.join('');
};

const sectionBlock = (section: RecordSection): string => `
  <div class="section">
    <p class="section-title">${escapeHtml(section.letter)}. ${escapeHtml(section.title)}</p>
    ${
      section.grid
        ? `<table class="rows vital-grid"><tbody>${vitalRows(section.rows)}</tbody></table>`
        : `<table class="rows"><tbody>${section.rows
            .map(
              ([label, value]) =>
                `<tr><th>${escapeHtml(label)}</th><td>${lines(value)}</td></tr>`,
            )
            .join('')}</tbody></table>`
    }
  </div>`;

/** Body HTML dokumen rekam medis; dipakai sama persis oleh pratinjau, cetak, dan unduhan PDF. */
export const buildVisitRecordBody = (
  booking: Booking,
  visit: PastVisit,
  record: MedicalRecord | undefined,
  patient?: Patient,
  sipOverride?: string,
): string => {
  const sipValue = (sipOverride ?? '').trim() || currentSip();
  const sections = visitSections(record, visit);
  const visitDate =
    visit.code && visit.code !== booking.code && visit.date
      ? visit.date
      : booking.date
        ? formatDmyDate(booking.date)
        : visit.date;
  const doctorName = record?.signatureByName?.trim() || DOCTOR.name;
  const address = [patient?.address, booking.phone].filter(Boolean).join(' · ');
  const map = record ? bodyMapBlock(record) : '';
  const photoBlock = record ? photoGridBlock(record) : '';

  // Peta lokasi lesi selalu tampil, tepat setelah pemeriksaan dermatologi;
  // foto klinis diletakkan setelah pemeriksaan estetika (atau di akhir).
  let mapPlaced = false;
  let photoPlaced = false;
  const sectionsHtml = sections
    .map((section) => {
      if (section.letter === 'D') {
        mapPlaced = true;
        return sectionBlock(section) + map;
      }
      if (section.letter === 'F' && photoBlock) {
        photoPlaced = true;
        return sectionBlock(section) + photoBlock;
      }
      return sectionBlock(section);
    })
    .join('');
  const content =
    (mapPlaced || !map ? sectionsHtml : sectionsHtml + map) +
    (photoPlaced || !photoBlock ? '' : photoBlock);

  return `
    <div class="clinical-doc">
      <header class="clinical-head">
        <div class="clinic-mark">
          <img class="clinic-logo" src="${BRAND_LOGO_DATA_URI}" alt="${escapeHtml(CLINIC.name)}" />
          <div>
            <p class="clinic-name">${escapeHtml(CLINIC.name)}</p>
            <p class="clinic-meta">${escapeHtml(CLINIC.address)}</p>
            <p class="clinic-meta">WhatsApp ${escapeHtml(CLINIC.whatsapp)} · ${escapeHtml(
              CLINIC.hours,
            )} WIB</p>
          </div>
        </div>
      </header>
      <p class="doc-title">REKAM MEDIS RAWAT JALAN</p>

      <div class="header-blocks">
        <div class="header-block">
          <span class="header-block-label">Kode Kunjungan</span>
          <span class="header-block-value mono">${escapeHtml(visit.code ?? booking.code ?? '—')}</span>
        </div>
        <div class="header-block">
          <span class="header-block-label">Tanggal &amp; Jam</span>
          <span class="header-block-value">${escapeHtml(`${visitDate} · ${booking.time} WIB`)}</span>
        </div>
        <div class="header-block">
          <span class="header-block-label">Dokter Pemeriksa</span>
          <span class="header-block-value">${escapeHtml(doctorName)}</span>
        </div>
        <div class="header-block secret">
          <span class="header-block-label">Dokumen Rahasia Medis</span>
        </div>
      </div>

      <table class="identity-table">
        <tbody>
          <tr>
            ${identityCell('No. RM', booking.rm, true)}
            ${identityCell('Nama Pasien', booking.name)}
          </tr>
          <tr>
            ${identityCell('NIK', booking.nik, true)}
            ${identityCell(
              'Tanggal Lahir / Umur',
              [booking.dob, ageDetail(booking.dob) || (booking.age ? `${booking.age} tahun` : '')]
                .filter(Boolean)
                .join(' / '),
            )}
          </tr>
          <tr>
            ${identityCell('Jenis Kelamin', booking.gender)}
            <td colspan="2"></td>
          </tr>
          <tr>
            <th>Alamat / No. HP</th>
            <td colspan="3">${escapeHtml(address || '—')}</td>
          </tr>
        </tbody>
      </table>

      ${content}

      <div class="endorse">
        <div class="endorse-box">
          <p class="endorse-place">Payakumbuh, ${escapeHtml(visitDate)}</p>
          ${
            record?.signature?.startsWith('data:image')
              ? `<img class="signature-image" src="${escapeHtml(record.signature)}" alt="Tanda tangan dokter" />`
              : '<div class="signature-space"></div>'
          }
          <p class="endorse-name">${escapeHtml(doctorName)}</p>
          <p class="endorse-sip">${escapeHtml(sipValue)}</p>
        </div>
      </div>

      <p class="doc-foot">
        Dokumen rahasia medis — jaga kerahasiaan dan akses sesuai ketentuan.
      </p>
    </div>
  `;
};

/** Dokumen HTML utuh (sumber sama untuk Pratinjau, Cetak, dan PDF server). */
export const buildMedicalRecordDocumentHtml = (
  booking: Booking,
  visit: PastVisit,
  record: MedicalRecord | undefined,
  options: {
    patient?: Patient;
    footer?: string;
    footerNote?: string;
    title?: string;
    sip?: string;
  } = {},
): string => {
  const title = options.title ?? `${booking.name} - Rekam Medis`;
  const body = buildVisitRecordBody(booking, visit, record, options.patient, options.sip);
  return `<!doctype html><html lang="id"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>${escapeHtml(title)}</title><style>${medicalRecordStyles}</style></head><body>${body}</body></html>`;
};
