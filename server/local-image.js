const detectImageMime = (buffer) => {
  if (!buffer || buffer.length < 12) return '';
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'image/png';
  }
  if (
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (buffer.toString('ascii', 4, 8) === 'ftyp') {
    const brand = buffer.toString('ascii', 8, 12);
    if (/^(heic|heix|hevc|mif1|msf1)$/.test(brand)) return 'image/heic';
  }
  return '';
};

export { detectImageMime };

/**
 * Proses gambar unggahan: pakai sharp bila tersedia (konversi WebP + resize).
 * Di dalam .exe (pkg) modul native sharp tidak tersedia; fallback memvalidasi
 * magic bytes dan menyimpan byte asli dengan nama .webp. Content-Type saat
 * disajikan dideteksi dari isi berkas.
 */
export async function processImage(buffer, { width, height, fit = 'inside', quality = 84 } = {}) {
  let sharp = null;
  try {
    // Nama modul disusun runtime agar bundler .exe tidak ikut mengemas modul native sharp.
    const moduleName = ['sha', 'rp'].join('');
    const mod = await import(moduleName);
    sharp = mod.default ?? mod;
  } catch {
    sharp = null;
  }
  if (sharp) {
    try {
      const probe = sharp(buffer, { failOn: 'none' });
      const meta = await probe.metadata();
      const format = String(meta.format ?? '').toLowerCase();
      if (!['jpeg', 'png', 'webp', 'heif'].includes(format)) {
        return { ok: false, message: 'Format foto harus JPG, PNG, WEBP, atau HEIC.' };
      }
      const resized = height
        ? probe.rotate().resize({ width, height, fit, withoutEnlargement: true })
        : probe.rotate().resize({ width, withoutEnlargement: true });
      const output = await resized.webp({ quality }).toBuffer();
      return { ok: true, buffer: output };
    } catch {
      return { ok: false, message: 'File yang dipilih bukan gambar yang valid.' };
    }
  }
  const mime = detectImageMime(buffer);
  if (!mime || mime === 'image/heic') {
    return { ok: false, message: 'Format foto harus JPG, PNG, atau WEBP di mode lokal.' };
  }
  return { ok: true, buffer };
}
