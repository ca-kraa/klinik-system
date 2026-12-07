import type { MedicalRecord } from '../stores/clinic';
import type { PastVisit } from '../stores/seed';

export type RecordRow = [label: string, value: string];

export interface RecordSection {
  title: string;
  rows: RecordRow[];
}

const filled = (value?: string): boolean => !!value && value.trim().length > 0;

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
        [
          'Foto klinis',
          [record.clinicalPhoto, ...(record.clinicalPhotos ?? [])].filter(filled).join(' · '),
        ],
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
