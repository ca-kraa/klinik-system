// Jalankan `astro build` dengan target yang ditentukan lewat argv.
// Default aman: bila tidak ditentukan, perlakukan sebagai 'web' agar kode
// desktop/Tauri tidak pernah ikut ter-render di build publik.
import { spawnSync } from 'node:child_process';

const target = process.argv[2] === 'desktop' ? 'desktop' : 'web';
const env = { ...process.env, PUBLIC_APP_TARGET: target };

const result = spawnSync('npx', ['astro', 'build'], {
  stdio: 'inherit',
  env,
  shell: true,
});

process.exit(result.status ?? 1);
