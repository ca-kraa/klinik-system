#!/usr/bin/env node
// Pasang icon aplikasi (logo DERMA VE, sama dengan favicon) ke dermave.exe.
// Pemakaian: node scripts/set-exe-icon.mjs [file.exe ...]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import * as PELibrary from 'pe-library';
import * as ResEdit from 'resedit';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const targets = process.argv.slice(2);
if (targets.length === 0) targets.push('dermave.exe', path.join('build', 'dermave.exe'));

// Ukuran kecil memakai PNG favicon yang sudah ada; ukuran besar dari apple-touch-icon (logo yang sama).
const sourceFor = (size) => {
  const small = path.join(root, 'public', `favicon-${size}x${size}.png`);
  if (size <= 48 && fs.existsSync(small)) return small;
  return path.join(root, 'public', 'apple-touch-icon.png');
};

const sizes = [16, 24, 32, 48, 64, 128, 256];

const pngEntries = [];
for (const size of sizes) {
  const png = await sharp(sourceFor(size))
    .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
  pngEntries.push({ size, png });
}

// Bangun berkas ICO dengan entri PNG (didukung Windows Vista+).
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(pngEntries.length, 4);

const entries = [];
let offset = 6 + 16 * pngEntries.length;
for (const { size, png } of pngEntries) {
  const entry = Buffer.alloc(16);
  entry.writeUInt8(size >= 256 ? 0 : size, 0);
  entry.writeUInt8(size >= 256 ? 0 : size, 1);
  entry.writeUInt8(0, 2);
  entry.writeUInt8(0, 3);
  entry.writeUInt16LE(1, 4);
  entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(png.length, 8);
  entry.writeUInt32LE(offset, 12);
  entries.push(entry);
  offset += png.length;
}

const ico = Buffer.concat([header, ...entries, ...pngEntries.map((item) => item.png)]);
const iconFile = ResEdit.Data.IconFile.from(ico);

for (const target of targets) {
  const file = path.resolve(root, target);
  if (!fs.existsSync(file)) {
    console.log(`Lewati (tidak ada): ${target}`);
    continue;
  }
  const data = fs.readFileSync(file);
  const exe = PELibrary.NtExecutable.from(data);
  const res = PELibrary.NtExecutableResource.from(exe);
  const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
  if (groups.length === 0) {
    console.error(`Tidak menemukan grup icon di ${target}`);
    process.exitCode = 1;
    continue;
  }
  for (const group of groups) {
    ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
      res.entries,
      group.id,
      group.lang,
      iconFile.icons.map((item) => item.data)
    );
  }
  res.outputResource(exe);
  const out = Buffer.from(exe.generate());
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, out);
  fs.renameSync(tmp, file);
  console.log(`Icon dipasang: ${target}`);
}
