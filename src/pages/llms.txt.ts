import type { APIRoute } from 'astro';
import { CLINIC, DOCTOR } from '../stores/seed';
import { PUBLIC_SERVICE_GROUPS } from '../lib/publicServices';

export const GET: APIRoute = () => {
  const configured = (import.meta.env.PUBLIC_SITE_URL as string | undefined)
    ?.trim()
    .replace(/\/$/, '');
  const origin = configured || '__SITE_ORIGIN__';
  const body = `# ${CLINIC.name}

> Praktik spesialis kulit, kelamin, dan estetika medis di Payakumbuh, Sumatera Barat, Indonesia.

## Ringkasan
${CLINIC.name} adalah praktik spesialis kulit dan kelamin di Payakumbuh yang melayani konsultasi dermatologi, venereologi, dan tindakan estetika medis. Pelayanan dilakukan oleh dokter spesialis dengan protokol privasi pasien dan booking online.

## Layanan
${PUBLIC_SERVICE_GROUPS.map(
  (group) => `### ${group.category}\n${group.services.map((service) => `- ${service.name}`).join('\n')}`,
).join('\n\n')}

## Dokter
- ${DOCTOR.name} — ${DOCTOR.title}

## Lokasi dan Jam Operasional
- Alamat: ${CLINIC.address}
- Jam operasional: ${CLINIC.hours} WIB
- WhatsApp: ${CLINIC.whatsapp}

## Halaman Publik
- [Beranda](${origin}/)
- [Booking Jadwal](${origin}/booking)
- [Tebus Resep Dokter](${origin}/booking/resep)
- [Ubah Jadwal](${origin}/booking/reschedule)
- [Cek Status Booking](${origin}/cek-status)
- [Kebijakan Privasi](${origin}/privasi)

## Catatan
Area workspace staf, portal staf, halaman pembayaran, dan tiket pasien tidak termasuk halaman publik.
`;
  return new Response(body, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
