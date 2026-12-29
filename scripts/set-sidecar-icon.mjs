#!/usr/bin/env node
// Pasang icon DERMA VE ke sidecar dermave-server (resource PE) agar tidak
// memakai icon Node.js bawaan. Pemakaian: node scripts/set-sidecar-icon.mjs <file.exe> [...]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as PELibrary from 'pe-library';
import * as ResEdit from 'resedit';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const iconPath = path.join(root, 'src-tauri', 'icons', 'icon.ico');
if (!fs.existsSync(iconPath)) {
  console.error(`Icon tidak ditemukan: ${iconPath}`);
  process.exit(1);
}
const targets = process.argv.slice(2);
if (targets.length === 0) {
  console.error('Pemakaian: node scripts/set-sidecar-icon.mjs <file.exe> [...]');
  process.exit(1);
}

const iconFile = ResEdit.Data.IconFile.from(fs.readFileSync(iconPath));

for (const target of targets) {
  const file = path.resolve(root, target);
  if (!fs.existsSync(file)) {
    console.log(`Lewati (tidak ada): ${target}`);
    continue;
  }
  const data = fs.readFileSync(file);
  // Sidecar hasil pkg membawa sertifikat bawaan Node; ganti resource tetap aman
  // karena file exe ini tidak ditandatangani ulang untuk distribusi.
  const exe = PELibrary.NtExecutable.from(data, { ignoreCert: true });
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
  console.log(`Icon DERMA VE dipasang: ${target}`);
}
