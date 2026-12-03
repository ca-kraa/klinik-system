# Database — Prisma + Cloudflare D1

Skema sumber kebenaran ada di [`schema.prisma`](./schema.prisma). Targetnya
**Cloudflare D1** (SQLite), jadi skema memakai `provider = "sqlite"` tanpa enum,
tanpa array/JSON native (kolom `[JSON]` disimpan sebagai String), dan tanggal/jam
praktik berupa String.

Belum ada yang di-deploy. Semua perintah di bawah hanya berjalan lokal.

## Cek skema

```bash
DATABASE_URL="file:./dev.db" npx prisma validate
DATABASE_URL="file:./dev.db" npx prisma format
```

`prisma` sudah terpasang sebagai devDependency. `@prisma/client` belum dipasang
karena aplikasi masih memakai store localStorage.

## Migrasi SQL untuk D1

`d1/0001_init.sql` adalah hasil:

```bash
DATABASE_URL="file:./dev.db" npx prisma migrate diff \
  --from-empty --to-schema-datamodel prisma/schema.prisma --script > prisma/d1/0001_init.sql
```

Saat backend mulai dikerjakan, migrasi diterapkan ke D1 (nanti, bukan sekarang):

```bash
npx wrangler d1 migrations apply <database-name> --local   # lokal
npx wrangler d1 migrations apply <database-name> --remote  # deploy (belum)
```

## Rencana runtime (belum dipasang)

```bash
npm i @prisma/client @prisma/adapter-d1
```

```ts
import { PrismaD1 } from '@prisma/adapter-d1';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient({ adapter: new PrismaD1(env.DB) });
```

Catatan keamanan:

- `Staff.passwordHash` wajib diisi hash argon2/bcrypt — jangan pernah plaintext.
- Data pasien, rekam medis, resep, dan tagihan adalah data pribadi sensitif;
  otorisasi per peran (register, dokter, apoteker, superadmin) harus dicek di
  server, bukan hanya di UI.
- `Patient.phone` dan `Patient.nik` unik. Simpan nomor HP dalam digit
  ternormalisasi agar `08xx` dan `+62 8xx` tidak jadi dua pasien.
