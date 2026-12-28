// Buat gambar banner + dialog installer WiX dari logo DERMA VE.
//
// Ukuran wajib WiX: banner 493x58 (kepala wizard) dan dialog 493x312 (panel
// kiri). Latar ivory hangat #FAF7F2 dengan aksen espresso dari logo. Hasilnya
// BMP 256 warna (lihat scripts/bmp256.py) supaya kontrol Bitmap Windows
// Installer mau menampilkannya.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOGO = path.join(ROOT, 'public', 'images', 'brand', 'derma-ve-logo-horizontal.svg');
const OUT_DIR = path.join(ROOT, 'src-tauri', 'icons', 'wix');
const IVORY = '#FAF7F2';
const ESPRESSO = '#6B4C35';

const BANNER = { width: 493, height: 58 };
const DIALOG = { width: 493, height: 312 };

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

const logoSvg = await readFile(LOGO);
await mkdir(OUT_DIR, { recursive: true });

/** Render logo SVG ke PNG dengan lebar tertentu (density tinggi agar tajam). */
const renderLogo = (width) =>
  sharp(logoSvg, { density: 200 }).resize({ width, fit: 'inside' }).png().toBuffer();

const canvas = ({ width, height }) =>
  sharp({ create: { width, height, channels: 3, background: IVORY } });

// Banner: logo rata kiri + garis aksen espresso di tepi bawah.
const bannerLogoWidth = 200;
const bannerLogo = await renderLogo(bannerLogoWidth);
const bannerMeta = await sharp(bannerLogo).metadata();
const bannerHeight = bannerMeta.height ?? 40;
const accent = await sharp({
  create: {
    width: BANNER.width,
    height: 3,
    channels: 3,
    background: ESPRESSO,
  },
})
  .png()
  .toBuffer();
const bannerPng = await canvas(BANNER)
  .composite([
    { input: bannerLogo, left: 20, top: Math.round((BANNER.height - bannerHeight) / 2) },
    { input: accent, left: 0, top: BANNER.height - 3 },
  ])
  .png()
  .toBuffer();

// Dialog: logo di tengah panel, garis aksen tipis di bagian bawah.
const dialogLogoWidth = 300;
const dialogLogo = await renderLogo(dialogLogoWidth);
const dialogMeta = await sharp(dialogLogo).metadata();
const dialogLogoHeight = dialogMeta.height ?? 56;
const dialogAccent = await sharp({
  create: {
    width: 180,
    height: 2,
    channels: 3,
    background: ESPRESSO,
  },
})
  .png()
  .toBuffer();
const dialogPng = await canvas(DIALOG)
  .composite([
    {
      input: dialogLogo,
      left: Math.round((DIALOG.width - dialogLogoWidth) / 2),
      top: Math.round(DIALOG.height / 2 - dialogLogoHeight / 2 - 24),
    },
    { input: dialogAccent, left: Math.round((DIALOG.width - 180) / 2), top: Math.round(DIALOG.height / 2 + 40) },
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
  execFileSync(PYTHON, [path.join(ROOT, 'scripts', 'bmp256.py'), pngPath, bmpPath], {
    stdio: 'inherit',
  });
}

await rm(temp, { recursive: true, force: true });
console.log('Gambar installer WiX dibuat di src-tauri/icons/wix');
