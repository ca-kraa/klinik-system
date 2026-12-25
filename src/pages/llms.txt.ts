import type { APIRoute } from 'astro';
import { CLINIC, DOCTOR } from '../stores/seed';
import { PUBLIC_SERVICE_GROUPS } from '../lib/publicServices';

const MAPS_URL =
  'https://www.google.com/maps/place/DERMA+VE/@-0.2321052,100.6178956,17z/data=!4m2!3m1!1s0x2e2ab59ccdbc6e7f:0xc2fc64a858487508';

export const GET: APIRoute = () => {
  const configured = (import.meta.env.PUBLIC_SITE_URL as string | undefined)
    ?.trim()
    .replace(/\/$/, '');
  const origin = configured && !/localhost/i.test(configured) ? configured : 'https://klinik-system.pages.dev';
  const whatsappDigits = CLINIC.whatsapp.replace(/[^\d]/g, '');
  const updated = new Date().toISOString().slice(0, 10);
  const body = `# ${CLINIC.name}

> Praktik privat spesialis dermatologi, venereologi, dan estetika medis di Payakumbuh, Sumatera Barat, Indonesia. Melayani pasien Sumatera Barat, Sumatera, dan seluruh Indonesia dengan booking online.

Situs resmi: ${origin}/
Diperbarui: ${updated}

## Ringkasan
${CLINIC.name} adalah praktik privat dokter spesialis kulit, kelamin, dan estetika medis di Payakumbuh. Pelayanan mencakup konsultasi dermatologi, venereologi, dan tindakan estetika medis dengan protokol privasi pasien serta booking online. Nama lain yang sering dipakai: Klinik Kulit Payakumbuh.

## Area Layanan
- Payakumbuh, Limapuluh Kota, Tanah Datar, Bukittinggi, Padang Panjang, Padang, Pariaman, Padang Pariaman, Solok, Sawahlunto, Pasaman, Pasaman Barat, Agam, Sijunjung, Dharmasraya, Pesisir Selatan, Solok Selatan, Kepulauan Mentawai (Sumatera Barat)
- Seluruh provinsi di Sumatera dan Indonesia; pasien luar kota memesan jadwal secara online lebih dulu.

## Layanan (${PUBLIC_SERVICE_GROUPS.reduce((total, group) => total + group.services.length, 0)} layanan aktif)
${PUBLIC_SERVICE_GROUPS.map(
  (group) => `### ${group.category}\n${group.services.map((service) => `- ${service.name}`).join('\n')}`,
).join('\n\n')}

## Dokter
- ${DOCTOR.name} — ${DOCTOR.title}
- ${DOCTOR.bio}

## Lokasi dan Jam Operasional
- Alamat: ${CLINIC.address}
- Jam operasional: ${CLINIC.hours} WIB
- WhatsApp: ${CLINIC.whatsapp} (${`https://wa.me/${whatsappDigits}`})
- Peta: ${MAPS_URL}

## Pertanyaan Umum
- Di mana lokasi praktik? Praktik berada di Payakumbuh, Sumatera Barat.
- Apakah melayani pasien luar daerah? Ya, pasien Sumatera Barat, Sumatera, dan seluruh Indonesia dapat booking online.
- Bagaimana cara booking? Buka halaman Booking, pilih tanggal dan jam, isi data pasien, lalu simpan tiket.
- Bagaimana cek status atau ubah jadwal? Gunakan halaman Cek Status atau Ubah Jadwal.
- Bagaimana tebus resep? Unggah foto resep di halaman Tebus Resep Dokter, lalu pilih jadwal pengambilan obat.
- Apakah data pasien dijaga? Ya, rekam medis hanya dibuka oleh dokter dan staf yang menangani kunjungan.

## Halaman Publik
- [Beranda](${origin}/) — profil praktik, dokter, layanan, lokasi, dan jadwal.
- [Booking Jadwal](${origin}/booking/) — pilih tanggal dan jam kunjungan.
- [Tebus Resep Dokter](${origin}/booking/resep/) — unggah resep dan pilih jadwal pengambilan obat.
- [Ubah Jadwal](${origin}/booking/reschedule/) — pindahkan jadwal kunjungan dengan kode booking.
- [Cek Status Booking](${origin}/cek-status/) — cek status kunjungan dengan kode booking.
- [Kebijakan Privasi](${origin}/privasi/) — cara data pasien dikelola.

## Sumber Teknis
- Sitemap: ${origin}/sitemap.xml
- Robots: ${origin}/robots.txt
- Hanya halaman di atas yang publik. Area workspace, portal staf, dan data pasien tidak untuk diindeks.
`;
  return new Response(body, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
