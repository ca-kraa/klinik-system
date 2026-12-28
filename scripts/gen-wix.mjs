// Bangun src-tauri/wix/main.wxs dari template dasar + daftar berkas dist/.
// Tauri menyalin template apa adanya, jadi daftar berkas hasil build Astro harus
// ditulis ulang setiap kali build agar nama aset ber-hash tetap cocok.
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const BASE = path.join(ROOT, 'src-tauri', 'wix', 'main.base.wxs');
const OUTPUT = path.join(ROOT, 'src-tauri', 'wix', 'main.wxs');

const posix = (value) => value.replace(/\\/g, '/');
const hash = (value, length = 24) => createHash('md5').update(value).digest('hex').slice(0, length);
const escapeXml = (value) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const files = [];
async function walk(dir, rel) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const nextRel = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) await walk(path.join(dir, entry.name), nextRel);
    else files.push(nextRel);
  }
}
await walk(DIST, '');
files.sort((a, b) => a.localeCompare(b));

// Kelompokkan berkas per direktori (relatif terhadap dist/).
const dirs = new Map([['', []]]);
for (const rel of files) {
  const parent = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';
  if (!dirs.has(parent)) dirs.set(parent, []);
  dirs.get(parent).push(rel);
  // Pastikan seluruh direktori induk terdaftar.
  const segments = parent ? parent.split('/') : [];
  for (let i = segments.length - 1; i >= 0; i -= 1) {
    const ancestor = segments.slice(0, i).join('/');
    if (!dirs.has(ancestor)) dirs.set(ancestor, []);
  }
}

const refs = [];
function renderComponent(rel) {
  const id = `I${hash(rel)}`;
  const guid = hash(rel, 32);
  const source = posix(path.join(DIST, rel));
  const name = escapeXml(rel.slice(rel.lastIndexOf('/') + 1));
  refs.push(`${i()}<ComponentRef Id="${id}"/>`);
  return (
    `${i()}<Component Id="${id}" Guid="${guid}" Win64="$(var.Win64)" KeyPath="yes">` +
    `<File Id="PathFile_${id}" Source="${escapeXml(source)}" Name="${name}" /></Component>`
  );
}

function renderDirectory(rel, indent) {
  const pad = ' '.repeat(indent);
  const id = rel ? `I${hash(`dir:${rel}`)}` : 'I1700389c68be4a04b4000e8304e7dd09';
  const name = rel ? escapeXml(rel.slice(rel.lastIndexOf('/') + 1)) : 'dist';
  const parts = [`${pad}<Directory Id="${id}" Name="${name}">`];
  for (const file of dirs.get(rel) ?? []) parts.push(`${pad}    ${renderComponent(file)}`);
  for (const child of [...dirs.keys()].filter((key) => key !== rel && (child0(key) === rel))) {
    parts.push(renderDirectory(child, indent + 4));
  }
  parts.push(`${pad}</Directory>`);
  return parts.join('\n');
}

function child0(key) {
  const parent = key.includes('/') ? key.slice(0, key.lastIndexOf('/')) : '';
  return parent;
}

const i = () => ' '.repeat(12);

let template = await readFile(BASE, 'utf8');
template = template.replace(/V:\\src-tauri/g, escapeXml(posix(path.join(ROOT, 'src-tauri'))));
template = template.replace('<!-- DIST_DIRECTORIES -->', renderDirectory('', 12));
template = template.replace('<!-- DIST_COMPONENT_REFS -->', refs.join('\n'));

await writeFile(OUTPUT, template);
console.log(`main.wxs ditulis: ${files.length} berkas dist`);
