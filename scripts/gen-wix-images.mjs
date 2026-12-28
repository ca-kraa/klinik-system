// Buat gambar banner + dialog installer WiX dari logo DERMA VE.
//
// Ukuran wajib WiX: banner 493x58 (kepala wizard) dan dialog 493x312 (panel
// kiri). Teks wizard WiX dirender di atas bitmap ini, jadi area teks sengaja
// dibiarkan polos:
//   - dialog: teks "Welcome to ... Setup Wizard" ada di kanan (x > 164),
//     logo hanya di panel kiri 0..164.
//   - banner: judul halaman ada di kiri (x < 350), logo hanya di kanan
//     x 360..478.
// Hasilnya BMP 256 warna (lihat scripts/bmp256.py) karena kontrol Bitmap
// Windows Installer hanya menerima 16/256 warna.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BRAND_DIR = path.join(ROOT, 'public', 'images', 'brand');
const LOGO_WIDE = path.join(BRAND_DIR, 'derma-ve-logo-horizontal.svg');
const LOGO_SQUARE = path.join(BRAND_DIR, 'derma-ve-logo-square.svg');
const OUT_DIR = path.join(ROOT, 'src-tauri', 'icons', 'wix');
const PREVIEW_DIR = process.env.DERMAVE_WIX_PREVIEW;

const IVORY = '#FAF7F2';
const PANEL = '#F5F0E8';
const ESPRESSO = '#5C3D2E';
const DIVIDER = '#E6DDD0';

const BANNER = { width: 493, height: 58 };
const DIALOG = { width: 493, height: 312 };
// Lebar panel samping dialog. Area kanan (x > 164) dipakai teks wizard.
const DIALOG_PANEL = 164;

// Python + Pillow dipakai untuk konversi palet 256 warna. Fallback ke Python
// yang dibundel Inkscape (Pillow sudah termasuk di sana).
const PYTHON_CANDIDATES = [
  process.env.DERMAVE_PYTHON,
  'C:/Program Files/Inkscape/bin/python.exe',
  'python',
  'python3',
].filter(Boolean);
const PYTHON = PYTHON_CANDIDATES.find(
  (candidate) => candidate.includes('/') === false || existsSync(candidate),
);
if (!PYTHON) throw new Error('Python + Pillow tidak ditemukan untuk konversi BMP.');

const wideSvg = await readFile(LOGO_WIDE);
const squareSvg = await readFile(LOGO_SQUARE);
await mkdir(OUT_DIR, { recursive: true });

/** Render logo SVG ke PNG yang muat di dalam kotak `box` (tanpa memperbesar). */
const renderLogo = (svg, box) =>
  sharp(svg, { density: 200 })
    .resize({ width: box.width, height: box.height, fit: 'inside', withoutEnlargement: true })
    .png()
    .toBuffer();

const canvas = (size, background) =>
  sharp({ create: { width: size.width, height: size.height, channels: 3, background } });

/**
 * Ambil hanya mark "V" dari logo kotak (mark di atas, tulisan DERMA VE di
 * bawah) dengan memotong kelompok piksel paling atas, lalu rapatkan tepinya.
 * Dipakai untuk banner karena area teks judul WiX sangat lebar.
 */
const renderMark = async (box) => {
  const rendered = await sharp(squareSvg, { density: 200 })
    .resize({ width: 400, height: 400, fit: 'inside', withoutEnlargement: true })
    .png()
    .toBuffer();
  const { data, info } = await sharp(rendered)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  const inkRow = (y) => {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * channels + 3] > 24) return true;
    }
    return false;
  };
  // Kelompok baris ber-tinta pertama dari atas adalah mark, sisanya tulisan.
  let start = 0;
  while (start < height && !inkRow(start)) start += 1;
  let end = start;
  while (end < height && inkRow(end)) end += 1;
  if (end - start < 8) throw new Error('Mark logo tidak terdeteksi.');
  const mark = sharp(rendered).extract({
    left: 0,
    top: start,
    width,
    height: end - start,
  });
  // Rapikan sisa ruang kosong di kiri/kanan.
  const trimmed = await mark.trim({ threshold: 12 }).png().toBuffer();
  return sharp(trimmed)
    .resize({ width: box.width, height: box.height, fit: 'inside', withoutEnlargement: true })
    .png()
    .toBuffer();
};

/** Garis solid selebar `width` dan setinggi `height`. */
const rule = (width, height, color) =>
  sharp({ create: { width, height, channels: 3, background: color } }).png().toBuffer();

// Banner: logo hanya di pojok kanan atas, kiri polos untuk judul halaman,
// ditutup garis espresso di tepi bawah.
const bannerLogo = await renderMark({ width: 34, height: 34 });
const bannerLogoMeta = await sharp(bannerLogo).metadata();
const bannerLogoWidth = bannerLogoMeta.width ?? 34;
const bannerLogoHeight = bannerLogoMeta.height ?? 34;
const bannerPng = await canvas(BANNER, IVORY)
  .composite([
    {
      input: bannerLogo,
      left: BANNER.width - 17 - bannerLogoWidth,
      top: Math.round((BANNER.height - bannerLogoHeight) / 2) - 1,
    },
    { input: await rule(BANNER.width, 2, ESPRESSO), left: 0, top: BANNER.height - 2 },
  ])
  .png()
  .toBuffer();

// Dialog: panel kiri ivory sedikit lebih gelap + logo di tengahnya. Area kanan
// dibiarkan polos agar teks wizard terbaca.
const dialogLogo = await renderLogo(squareSvg, { width: 110, height: 110 });
const dialogLogoMeta = await sharp(dialogLogo).metadata();
const dialogLogoWidth = dialogLogoMeta.width ?? 110;
const dialogLogoHeight = dialogLogoMeta.height ?? 83;
const dialogPng = await canvas(DIALOG, IVORY)
  .composite([
    {
      input: await canvas(
        { width: DIALOG_PANEL, height: DIALOG.height },
        PANEL,
      )
        .png()
        .toBuffer(),
      left: 0,
      top: 0,
    },
    {
      input: dialogLogo,
      left: Math.round((DIALOG_PANEL - dialogLogoWidth) / 2),
      top: Math.round((DIALOG.height - dialogLogoHeight) / 2),
    },
    {
      input: await rule(1, DIALOG.height, DIVIDER),
      left: DIALOG_PANEL,
      top: 0,
    },
  ])
  .png()
  .toBuffer();

const temp = await mkdtemp(path.join(tmpdir(), 'dvwix-'));
const targets = [
  { name: 'banner', png: bannerPng },
  { name: 'dialog', png: dialogPng },
];

for (const item of targets) {
  const pngPath = path.join(temp, `${item.name}.png`);
  const bmpPath = path.join(OUT_DIR, `${item.name}.bmp`);
  await writeFile(pngPath, item.png);
  if (PREVIEW_DIR) {
    await mkdir(PREVIEW_DIR, { recursive: true });
    await copyFile(pngPath, path.join(PREVIEW_DIR, `${item.name}.png`));
  }
  execFileSync(PYTHON, [path.join(ROOT, 'scripts', 'bmp256.py'), pngPath, bmpPath], {
    stdio: 'inherit',
  });
}

await rm(temp, { recursive: true, force: true });
console.log('Gambar installer WiX dibuat di src-tauri/icons/wix');
