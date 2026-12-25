import type { APIRoute } from 'astro';
import { CLINIC, DOCTOR } from '../stores/seed';
import { PUBLIC_SERVICE_GROUPS } from '../lib/publicServices';

export const GET: APIRoute = () => {
  const configured = (import.meta.env.PUBLIC_SITE_URL as string | undefined)
    ?.trim()
    .replace(/\/$/, '');
  const origin = configured || 'https://klinik-system.pages.dev';
  const body = `# ${CLINIC.name}

> Praktik privat spesialis dermatologi, venereologi, dan estetika medis di Payakumbuh, Sumatera Barat, Indonesia. Melayani pasien Sumatera Barat, Sumatera, dan seluruh Indonesia dengan booking online.

## Ringkasan
${CLINIC.name} adalah praktik privat dokter spesialis kulit, kelamin, dan estetika medis di Payakumbuh. Pelayanan mencakup konsultasi dermatologi, venereologi, dan tindakan estetika medis dengan protokol privasi pasien serta booking online.

## Area Layanan
- Payakumbuh, Limapuluh Kota, Tanah Datar, Bukittinggi, Padang Panjang, Padang, Pariaman, Solok, Sawahlunto, Pasaman, Pasaman Barat, Agam, Sijunjung, Dharmasraya, Pesisir Selatan, Solok Selatan, Kepulauan Mentawai (Sumatera Barat)
- Seluruh provinsi di Sumatera dan Indonesia; pasien luar kota memesan jadwal secara online lebih dulu.

## Layanan
${PUBLIC_SERVICE_GROUPS.map(
  (group) => `### ${group.category}\n${group.services.map((service) => `- ${service.name}`).join('\n')}`,
).join('\n\n')}

## Dokter
- ${DOCTOR.name} — ${DOCTOR.title}
- ${DOCTOR.bio}

## Lokasi dan Jam Operasional
- Alamat: ${CLINIC.address}
- Jam operasional: ${CLINIC.hours} WIB
- WhatsApp: ${CLINIC.whatsapp}

## Pertanyaan Umum
- Di mana lokasi praktik? Praktik berada di Payakumbuh, Sumatera Barat.
- Apakah melayani pasien luar daerah? Ya, pasien Sumatera Barat, Sumatera, dan seluruh Indonesia dapat booking online.
- Bagaimana cara booking? Buka halaman Booking, pilih tanggal dan jam, isi data pasien, lalu simpan tiket.
- Bagaimana cek status atau ubah jadwal? Gunakan halaman Cek Status atau Ubah Jadwal.

## Halaman Publik
- [Beranda](${origin}/)
- [Booking Jadwal](${origin}/booking)
- [Tebus Resep Dokter](${origin}/booking/resep)
- [Ubah Jadwal](${origin}/booking/reschedule)
- [Cek Status Booking](${origin}/cek-status)
- [Kebijakan Privasi](${origin}/privasi)
`;
  return new Response(body, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
