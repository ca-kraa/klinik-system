# Backend Specification — Klinik Badag

Status: planning document for the production backend. A local backend is already
implemented for development (see §0). Companion document: [`DATABASE.md`](./DATABASE.md).

---

## 0. Backend lokal (sudah ada)

Untuk demo lokal, repo ini punya backend sederhana tanpa database eksternal:

- `server.js` — Express: menyajikan `dist/` dan API state.
- `server/api.js` — REST API per fitur, semua menulis ke state yang sama:
  - `GET/PUT /api/state`, `GET /api/bootstrap` — sinkronisasi penuh.
  - `POST /api/auth/login`, `POST /api/auth/logout`.
  - `GET/POST /api/staff`, `PATCH /api/staff/:id`.
  - `GET/POST /api/patients`, `PATCH /api/patients/:rm`.
  - `GET/POST /api/bookings`, `GET/PATCH/DELETE /api/bookings/:code`,
    `PUT /api/bookings/:code/allergies`, `POST /api/slots`, `GET /api/availability`.
  - `GET/PUT /api/medical-records/:code`, `PUT /api/soap/:code`.
  - `GET/POST /api/prescriptions`, `PATCH /api/prescriptions/:id`.
  - `GET/POST /api/invoices`, `PATCH /api/invoices/:id`, `POST /api/invoices/:id/pay`.
  - `GET /api/calls/current`, `POST/DELETE /api/calls`.
  - `GET/PUT /api/settings`.
  - `GET/POST /api/stock`, `POST /api/stock-entry`, `GET/POST /api/drugs`,
    `POST /api/reset`.
- `src/lib/api.ts` — klien yang dipanggil aksi store (`addPatient`, `addBooking`,
  `toggleRxCheck`, `payInvoice`, `postCall`, dan seterusnya).
- `server/store.js` — menyimpan satu dokumen state ke `.data/clinic-state.json`
  (gitignored, ditulis atomik).
- `src/lib/sync.ts` — klien: hidrasi dari API, dorong perubahan store, dan
  sinkronisasi perubahan dari perangkat lain. Bila API tidak tersedia, aplikasi
  tetap memakai `localStorage` seperti semula.
  - **SSE** `GET /api/events` (cookie sesi staf atau cookie layar) menyiarkan
    `hello` + `change { version, kind }` setiap state berubah. Event hanya berisi
    nomor versi; klien menarik `GET /api/state` yang sudah difilter per peran,
    jadi nama pasien tidak ikut tersiar ke layar publik.
  - **Polling 1,5 detik** tetap berjalan sebagai cadangan bila SSE terputus atau
    tidak didukung. Saat koneksi pulih, versi dari event `hello`/`change`
    memicu tarik ulang state, sehingga panggilan yang terlewat tidak hilang.
  - `POST /api/calls` idempoten untuk klik ganda/retry dalam 2 detik dan mencatat
    `device` (dari klien atau User-Agent) di entri panggilan dan log aktivitas.
  - Status koneksi tampil di layar antrean: tersambung, menyambung ulang, terputus
    (memakai polling).

### Remote / internet

SSE dan polling memakai origin yang sama, jadi tunnel harus meneruskan cookie dan
streaming tanpa buffering. Jalankan build produksi, bukan dev server:

```bash
npm run build && npm start
cloudflared tunnel --url http://localhost:4321   # atau reverse proxy HTTPS lain
export TRUST_PROXY=1                            # agar cookie Secure + HSTS aktif
```

Set `TRUST_PROXY=1` hanya jika ada reverse proxy yang menangani HTTPS. Endpoint
`/api/events` mengirim `X-Accel-Buffering: no`; bila memakai nginx, matikan juga
`proxy_buffering` untuk lokasi `/api/events`. Tidak ada port WebSocket terpisah —
klien remote terhubung ke origin yang sama dengan halaman, sehingga NAT/firewall
cukup membuka HTTPS di tunnel/proxy.

```bash
npm run build
npm start          # http://localhost:4321, bisa dibuka dari perangkat lain di LAN
npm run dev        # API yang sama juga aktif di dev server Astro
```

API lokal sudah memakai sesi cookie HttpOnly, hash password staf, otorisasi per
peran, dan penyaringan state (`STATE_KEYS_BY_ROLE`). Yang **belum** siap produksi:
state masih satu file JSON (bukan database transaksional), data seed masih ikut
bundle klien, dan sesi disimpan di memori proses sehingga hilang saat restart.
Saat deploy ke Cloudflare Pages + D1, pindahkan endpoint ini ke Pages Functions dan
jangan kirim data sensitif ke klien selain yang dibutuhkan halaman. Bagian §1–§15
di bawah tetap menjadi acuan backend produksi.

This document lists everything that must be built to move the clinic prototype from
browser `localStorage` state to a real backend: architecture, authentication and
roles, API contracts, business rules, validation, realtime queue calls, printing
data, security, testing, migration, and a phased task list.

---

## 1. Scope

The current app is a static Astro site with React islands. All state lives in
`localStorage` under the `dv_clinic:` prefix:

| Key | What it holds |
| --- | --- |
| `dv_clinic:bookings` | Queue bookings (public booking + walk-in) |
| `dv_clinic:patients` | Patient master, No. RM generated automatically |
| `dv_clinic:prescriptions` | E-prescriptions and their items |
| `dv_clinic:invoices` | Pharmacy checkout invoices and payments |
| `dv_clinic:medical-records` | Dermatology / venereology / aesthetic records |
| `dv_clinic:staff` | Staff accounts, roles, active flag |
| `dv_clinic:session` | Logged-in Staff ID |
| `dv_clinic:settings` | Opening hours, slot length, closed days |
| `dv_clinic:active-call` | The queue call currently shown on the display page |
| `dv_clinic:rx-drafts` | Doctor's in-progress prescription drafts |
| `dv_clinic:call-lang`, `:call-voice`, `:call-rate` | Display voice preferences (device-local) |

The backend must own every one of those, except the per-device voice preferences,
which stay in the browser.

Out of scope for this phase:

- Online payments / payment gateway.
- SMS / WhatsApp notifications.
- Multi-clinic tenancy.
- Patient self-service accounts.
- File uploads (medical record photos are represented by a Yes/No field only).
- Server-side PDF generation (printing stays in the browser, as today).

---

## 2. Recommended architecture

Two viable paths. Pick one before writing code.

### Option A — Node + Fastify + PostgreSQL (recommended)

- **Runtime**: Node.js 22 LTS, TypeScript strict.
- **HTTP**: Fastify 5 (`@fastify/cookie`, `@fastify/helmet`, `@fastify/rate-limit`, `@fastify/cors`).
- **DB access**: `pg` + `node-pg-migrate`, or Prisma if the team prefers a schema-first ORM.
- **Validation**: Zod schemas shared with the frontend types.
- **Sessions**: opaque random token in an `HttpOnly` cookie, hashed in `staff_sessions`.
- **Realtime**: Server-Sent Events for the queue display.
- **Jobs**: none initially. Cleanup of expired sessions runs on a timer inside the app.

Why: cheap to run anywhere, no vendor lock-in, straightforward to share validation
code with the existing TypeScript frontend, and PostgreSQL supports the transactional
queue-code and seat-allocation rules the clinic needs.

### Option B — Supabase

- Postgres + Row Level Security for roles, GoTrue for staff login, Realtime channels
  for the queue display, Edge Functions for the transactional booking rules.
- Staff IDs (`RG-…`, `DK-…`) are **not** emails, so custom login still needs a small
  server function that maps Staff ID → auth user, or an `auth.users` row per staff
  created by an admin function.
- Suitable if the team wants managed hosting and has no server operator.

Do **not** expose the database directly to the browser from either option: all writes
go through validated server endpoints, because business rules (slot capacity, queue
codes, status transitions) cannot be enforced safely in the client.

### Environments

| Environment | Purpose | Data |
| --- | --- | --- |
| Local | Development | Docker Postgres, seeded demo data |
| Staging | Integration tests, demo | Separate database, seeded demo data |
| Production | Real clinic | Real data, automated backups |

---

## 3. Domain model and invariants

Every invariant below must be enforced inside a database transaction, not only in
the UI.

1. **Slot capacity** — at most `clinic.slot_capacity` (currently 4) active bookings
   per `(date, time)`. Cancelled bookings free a seat. The seat number `1..capacity`
   is assigned at insert time and is unique per slot.
2. **No booking in the past / on a closed day** — the server decides "today" in
   `Asia/Jakarta`; never trust a client-supplied date for this check.
3. **Booking status** — allowed transitions only:
   `Booked → Checked-In → In Room → Completed`, plus `→ Cancelled` from
   `Booked`/`Checked-In` (cancelling removes the booking from the active queue and
   frees the seat). Everything else is `409 Conflict`.
4. **Queue code** — `DV-###` for `Kulit`/`Kelamin`, `ES-###` for `Estetika`,
   increasing per clinic day, three digits, no reuse after cancellation. Generation
   must be atomic (`queue_counters` row lock).
5. **Patient No. RM** — `RM-####`, strictly increasing, unique, never reused.
6. **One medical record per booking** — keyed by `booking_id`; only `dokter` and
   `superadmin` may read or write it.
7. **Prescription status** — `Pending → Compounding → Ready for Pickup`.
   Moving to `Ready for Pickup` also moves the matching open invoice to stage
   `Ready` and notifies the cashier dashboard.
8. **Prescription items** — quantities are whole numbers ≥ 1; item names are unique
   within a prescription (the checklist is keyed by item name).
9. **Invoice** — one open invoice per booking; paying is a one-way transition
   `Open → Paid`. `total` is stored as a snapshot in rupiah (integer). Cash payments
   require `tendered >= total`; the 10% discount toggle is applied to the stored
   total at payment time. Paying twice returns the already-paid invoice (idempotent).
10. **Active call** — at most one active call at any moment. Publishing a new call
    ends the previous one and broadcasts a `call.created` event.
11. **Staff** — Staff ID is generated by the server, never supplied by a client.
    Deactivated staff cannot log in and existing sessions are rejected.
12. **Idle session** — a session expires after 30 minutes without a request; the
    client shows the last 60 seconds countdown. The server is authoritative.
13. **Display privacy** — the queue display receives masked names only. Full patient
    names must never be returned by display endpoints.

---

## 4. Authentication and access control

### Staff login

- `POST /api/v1/auth/login` with `{ staffId, password }`.
- Look up the staff member case-insensitively by Staff ID.
- Verify the password with Argon2id (bcrypt cost ≥ 12 is an acceptable fallback).
- Reject inactive accounts with `403 account_inactive`.
- Use one generic message for "unknown Staff ID" and "wrong password" to prevent
  account enumeration; rate-limit by IP and by Staff ID (e.g. 10 attempts / 15 min).
- On success create a server session and set an opaque `HttpOnly`, `Secure`,
  `SameSite=Lax` cookie. Rotate the session ID on login.
- Return `{ staff: { id, name, role, active }, home }`, where `home` is the
  role's landing route (`ROLE_HOME`).

### Sessions

- Store `token_hash` (SHA-256 of the opaque token), `staff_id`, `created_at`,
  `last_seen_at`, `expires_at`, `revoked_at`.
- `expires_at = last_seen_at + 30 minutes`.
- Every authenticated request slides `last_seen_at`/`expires_at`; write at most once
  per minute to avoid write amplification.
- `GET /api/v1/auth/me` returns the current staff member or `401`.
- `POST /api/v1/auth/logout` revokes the session and clears the cookie.
- Client must call the backend logout when the idle countdown ends, and must treat
  `401` from any endpoint as "signed out".
- CSRF: cookie sessions require an `Origin` check on every unsafe method; reject
  cross-origin requests. Add a per-session CSRF token only if a cross-site frontend
  is ever introduced.

### Role matrix

| Capability | register | dokter | apoteker | kasir | superadmin |
| --- | :-: | :-: | :-: | :-: | :-: |
| Create patient / walk-in booking | ✓ | ✓ | — | — | ✓ |
| Read bookings, check in, call room | ✓ | ✓ | read | read | ✓ |
| Read / write medical records | — | ✓ | — | — | ✓ |
| Read prescriptions | — | ✓ | ✓ | — | ✓ |
| Advance prescription / checklist | — | — | ✓ | — | ✓ |
| Read invoices, take payment | — | ✓ | — | ✓ | ✓ |
| Read / update clinic settings | — | ✓ | — | — | ✓ |
| List / create / deactivate staff | — | — | — | — | ✓ |
| Publish queue call | ✓ | ✓ | ✓ | — | ✓ |
| View queue display | ✓ | ✓ | ✓ | ✓ | ✓ |

Server middleware must resolve the role from the session on every request; never
accept a role or Staff ID from the request body. Object-level checks (IDOR) are
mandatory: a `kasir` may pay invoices but may not open a medical record.

---

## 5. API conventions

- Base path `/api/v1`, JSON only, `camelCase` fields matching the TypeScript types
  in `src/stores/*` so the frontend adapters stay thin.
- Dates: `YYYY-MM-DD`; times: `HH:MM` (24h); timestamps: ISO 8601 with offset.
  Schedule comparison happens in `Asia/Jakarta`.
- Money: integer rupiah, never floats.
- Errors: RFC 7807-style object:

```json
{
  "error": {
    "code": "slot_full",
    "message": "Slot 10:30 sudah penuh.",
    "field": "time"
  }
}
```

- Status codes: `400` validation, `401` unauthenticated, `403` forbidden,
  `404` not found, `409` conflict (capacity, invalid transition, duplicate),
  `422` business rule failure, `429` rate limited, `500` unexpected.
- `Idempotency-Key` header supported on `POST /bookings`, `POST /invoices/:id/pay`,
  and `POST /calls`; replaying the same key returns the original result.
- Optimistic concurrency on mutable clinical records and prescriptions via
  `updatedAt` + `If-Unmodified-Since` (or a `version` integer), returning `409`
  when another user saved first.
- List endpoints return `{ items, total }` with `limit` (default 50, max 200) and
  `offset`; filters accepted as query parameters.

---

## 6. Endpoint contracts

### 6.1 Auth

| Method | Path | Roles | Notes |
| --- | --- | --- | --- |
| POST | `/auth/login` | public | `{ staffId, password }` → session cookie + staff |
| POST | `/auth/logout` | any | Revokes the current session |
| GET | `/auth/me` | any | Current staff or `401` |
| POST | `/auth/heartbeat` | any | Optional explicit slide; else sliding middleware |

### 6.2 Staff management

| Method | Path | Roles | Notes |
| --- | --- | --- | --- |
| GET | `/staff` | superadmin | List all staff (never return password hashes) |
| POST | `/staff` | superadmin | `{ name, role, password }`; server generates the Staff ID |
| PATCH | `/staff/:id/active` | superadmin | `{ active: boolean }`; cannot deactivate yourself |
| GET | `/staff/id-preview?role=` | superadmin | Optional: preview a generated ID before saving |

Validation: name 3–120 characters; role must be one of the four creatable roles
(never `superadmin` from the UI); password minimum 6 characters for parity with the
current UI copy (raise to 8 when the UI copy changes). Staff IDs match
`^[A-Z]{2,4}-[A-Z0-9]{3,8}$` and use the `RG`, `DK`, `AP`, `KS` prefixes.

### 6.3 Patients

| Method | Path | Roles | Notes |
| --- | --- | --- | --- |
| GET | `/patients?q=` | register, dokter, superadmin | Search by name, No. RM, phone, birth date, address |
| GET | `/patients/:rm` | register, dokter, superadmin | Patient detail |
| POST | `/patients` | register, dokter, superadmin | Creates patient, returns generated `rm` |
| PATCH | `/patients/:rm` | register, dokter, superadmin | Updates demographics |

Search must be case-insensitive; phone matching compares digits only (minimum 3
digits) to mirror `findPatientByPhone`. Birth date cannot be in the future; sex is
`L`/`P`; NIK, when present, is exactly 16 digits and stored as text.

### 6.4 Bookings and availability

| Method | Path | Roles | Notes |
| --- | --- | --- | --- |
| GET | `/availability?date=ISO` | public | `{ date, closed, openTime, closeTime, slotMinutes, capacity, slots:[{ time, seatsLeft, state }] }` |
| GET | `/bookings?date=&status=&limit=&offset=` | authenticated | Operational list |
| GET | `/bookings/:code` | authenticated | Single booking |
| POST | `/bookings` | register, dokter, superadmin (public online booking allowed only via a dedicated public endpoint, see below) | Creates a booking, assigns queue code and seat |
| PATCH | `/bookings/:code/status` | register, dokter, superadmin | `{ status }`, validated transitions |
| POST | `/bookings/:code/cancel` | register, dokter, superadmin | Frees the seat, keeps the audit trail |
| GET | `/public/availability?date=ISO` | public | Same payload, rate-limited |
| POST | `/public/bookings` | public | Online booking; rejects duplicate phone+slot abuse via rate limit |

`POST /bookings` body:

```json
{
  "name": "Sari Wulandari",
  "phone": "081234567821",
  "rm": "RM-0001",
  "dob": "1994-03-12",
  "sex": "P",
  "nik": "3273014203940002",
  "category": "Kulit",
  "concern": "Bercak gelap di pipi kanan",
  "date": "2026-12-02",
  "time": "10:30",
  "online": true
}
```

Behaviour:

- If `rm` is supplied, attach to that patient; otherwise match by normalized phone,
  otherwise create a patient inside the same transaction.
- Validate the slot is open and not full; assign the lowest free seat under an
  advisory lock in `(date, time)`.
- Generate the queue code atomically; return `201` with the created booking.
- Re-check "not in the past" on the server using `Asia/Jakarta`.

`GET /availability` computes `seatsLeft = capacity - activeBookings(date,time)`.
Slots that are in the past for today are returned with `state: "past"` and
`seatsLeft: 0`; closed days return `closed: true` and no slots.

### 6.5 Prescriptions

| Method | Path | Roles | Notes |
| --- | --- | --- | --- |
| GET | `/prescriptions?status=` | dokter, apoteker, superadmin | Queue + detail |
| POST | `/prescriptions` | dokter, superadmin | Completes the consultation and creates the prescription |
| PATCH | `/prescriptions/:id` | apoteker, superadmin | `{ notes?, batchVerified? }` |
| PATCH | `/prescriptions/:id/status` | apoteker, superadmin | `{ status }`, validated transitions |
| PUT | `/prescriptions/:id/checks/:itemName` | apoteker, superadmin | `{ checked: true/false }` |

`POST /prescriptions` body:

```json
{
  "bookingCode": "DV-001",
  "items": [
    {
      "name": "Doxycycline 100mg",
      "route": "oral",
      "dosage": "2 × 1 kapsul",
      "application": "Sesudah makan, pagi dan malam.",
      "qty": 30
    }
  ]
}
```

Transaction: ensure the booking exists and is not already completed, set
`bookings.status = 'Completed'`, insert the prescription and items, clear the
doctor's draft, write an audit event. Price/stock lookups stay client-side for the
prototype; the server stores the chosen item snapshot as sent.

### 6.6 Invoices and payments

| Method | Path | Roles | Notes |
| --- | --- | --- | --- |
| GET | `/invoices?status=&stage=` | dokter, kasir, superadmin | Checkout list |
| GET | `/invoices/:id` | dokter, kasir, superadmin | Detail with items |
| POST | `/invoices/:id/pay` | kasir, dokter, superadmin | `{ method, tendered, discount }` |

Payment rules:

- Only `status = 'Open'` can be paid; a replay with a matching `Idempotency-Key`
  returns the stored payment.
- `method` must be one of `Cash (Tunai)`, `QRIS`, `Debit / Credit Card`,
  `Bank Transfer`.
- `total` = subtotal × 0.9 when the discount toggle is on, rounded to the nearest
  rupiah; subtotal = Σ(qty × unit).
- Cash: `tendered` is required and must be ≥ total; other methods ignore `tendered`.
- Store `paid_by_staff_id`, `paid_at`; emit an audit event.

### 6.7 Medical records

| Method | Path | Roles | Notes |
| --- | --- | --- | --- |
| GET | `/medical-records/:bookingCode` | dokter, superadmin | Returns the record or a 200 with `null` |
| PUT | `/medical-records/:bookingCode` | dokter, superadmin | Full upsert of sections B–J |

Upsert replaces the whole record (the UI edits a draft and saves once). Enforce
`updatedAt` optimistic concurrency; return `409` on a stale save. Validate enum
fields against the exact UI values, all arrays contain only known labels, and
`followUpDate` is not in the past. The server stamps `updatedAt`, `updatedBy`.

### 6.8 Clinic settings

| Method | Path | Roles | Notes |
| --- | --- | --- | --- |
| GET | `/settings` | any authenticated | Read (needed by booking flows) |
| PUT | `/settings` | dokter, superadmin | Full replace of opening hours |

Validation: `openTime`/`closeTime` are `HH:MM` between 07:00 and 23:00;
`slotMinutes` ∈ `{15, 30, 45, 60}`; `closedDays` ⊆ `{0..6}` and must not contain
all seven days; `closeTime > openTime`.

### 6.9 Queue calls and the display

| Method | Path | Roles | Notes |
| --- | --- | --- | --- |
| GET | `/calls/current` | authenticated | Latest active call token (masked name) |
| POST | `/calls` | register, dokter, apoteker, superadmin | `{ bookingCode, destination }` |
| GET | `/calls/stream` | authenticated | SSE stream of call events |
| GET | `/display/queue?date=` | authenticated | Masked display list: code, masked name, time, category |

`POST /calls` ends the previous active call, inserts a new one, and broadcasts:

```text
event: call.created
data: {"code":"DV-001","maskedName":"S**** W********","destination":"dokter","at":"09:42","calledAt":"2026-12-02T02:42:11.000Z"}
```

The display subscribes over SSE; it falls back to polling `/calls/current` every
10 seconds if SSE is unavailable. The server derives `destination` from the caller's
role where it can (`dokter` → `dokter`, `apoteker` → `apoteker`) and rejects a
mismatch for other roles. Masking is done server-side: first character of each word
plus `*` for the rest (minimum three asterisks).

### 6.10 Health and operations

- `GET /healthz` — process liveness (no auth).
- `GET /readyz` — database connectivity (no auth, not exposed publicly).
- Structured JSON logs (`pino`) with request id, route, status, duration, staff id;
  never log passwords, tokens, patient clinical text, or NIK.
- Audit events for login success/failure, staff create/deactivate, booking
  create/cancel, status changes, prescription transitions, payments, medical record
  saves, call publishing, settings changes.

---

## 7. Validation summary

Centralize Zod schemas in a shared package so frontend forms and the API agree.

| Field | Rule |
| --- | --- |
| Staff name | 3–120 chars after trim |
| Password | min 6 chars (raise to 8 with a UI copy change) |
| Staff ID | `^[A-Z]{2,4}-[A-Z0-9]{3,8}$`, server-generated |
| Patient name | 2–120 chars |
| Phone | digits 8–15 after normalization; keep the original formatting |
| Birth date | valid `YYYY-MM-DD`, not in the future |
| NIK | optional, exactly 16 digits |
| Concern / notes | ≤ 2000 chars; reject control characters; escape on output |
| Booking time | must be one of the generated slot times for that date |
| Prescription item qty | integer 1–999 |
| Medical record free text | ≤ 4000 chars per field |
| Body map / checklist arrays | only known labels, de-duplicated, max 40 entries |
| Payment tendered | integer ≥ 0; cash ≥ total |

Text is stored as plain text and rendered as text in React; HTML printing must keep
escaping untrusted values (the sticker print already escapes; medical record and
receipt print must do the same before rendering into a new window).

---

## 8. Frontend integration plan

Do not rewrite the UI. Add a thin data layer and keep the existing stores as cache.

1. Create `src/lib/api/client.ts` with `fetch` wrapper, error normalization, and
   401 → clear session + redirect to `/staff-portal`.
2. Replace each store action with an async API call plus an optimistic update:
   - `addPatient`, `updatePatient` → `POST/PATCH /patients`
   - `createBooking`, `updateBookingStatus`, `cancelBooking` → `/bookings`
   - `completeConsultation`, `advancePrescription`, `toggleRxCheck`,
     `updatePrescription` → `/prescriptions`
   - `payInvoice` → `/invoices/:id/pay`
   - `saveMedicalRecord` → `PUT /medical-records/:code`
   - `saveSettings` → `PUT /settings`
   - `login`, `logout`, `addStaff`, `toggleStaffActive` → `/auth`, `/staff`
   - `setActiveCall` → `POST /calls`
3. Hydrate stores on workspace mount (`GET` bootstrap) instead of reading
   `localStorage`; keep only the session-independent display cache if desired.
4. Replace `storage` events for the queue display with an SSE subscription plus a
   polling fallback; keep the same `ActiveCall` shape.
5. Delete the localStorage persistence once parity is verified; keep the
   `dv_clinic:call-lang/voice/rate` preferences local.
6. Keep the printed documents in the browser: the backend supplies data, the client
   renders ticket, receipt, medical record, and drug stickers.

Suggested shared types package: `packages/contracts` (or `src/lib/contracts`) with
the TypeScript types currently in `src/stores/seed.ts` and `src/stores/clinic.ts`.

---

## 9. Migration from the prototype

1. Write `scripts/export-localstorage.ts` that reads the ten keys from a browser
   profile and writes one JSON file (no secrets; staff passwords are hashed on
   import).
2. Write `scripts/import-seed.ts` that imports patients, bookings, prescriptions,
   invoices, medical records, staff, and settings in dependency order inside one
   transaction, preserving dates and No. RM.
3. Recompute queue counters from imported booking codes, and align the patient RM
   sequence above the highest imported RM.
4. Verify counts per table and spot-check the demo accounts (`RG-0021`, `NK-0142`,
   `AP-0033`, `KS-0008`, `SA-0001`) with password `aura2026` hashed at import.
5. Keep the current seed data as the staging fixture; production starts from the
   clinic's real master data.

---

## 10. Security checklist

- [ ] Argon2id password hashing; no plaintext passwords anywhere.
- [ ] Session cookies `HttpOnly`, `Secure`, `SameSite=Lax`; rotation on login.
- [ ] Server-side RBAC on every route, including object-level checks.
- [ ] Origin/CSRF check on all unsafe methods.
- [ ] Rate limits on `/auth/login`, `/public/bookings`, `/calls`.
- [ ] No patient names, NIK, clinical notes, or voice data in logs.
- [ ] Display endpoints return masked names only.
- [ ] Parameterized SQL only; no string-built queries.
- [ ] All user text escaped when printed into a new window.
- [ ] Database not publicly reachable; least-privilege DB user.
- [ ] Secrets from environment variables; no `.env` committed.
- [ ] Backups encrypted; restore tested.
- [ ] Dependency audit in CI (`npm audit`, Dependabot/Renovate).

---

## 11. Testing strategy

- **Unit** — validation schemas, queue-code formatting, money rounding, name
  masking, status-transition guards.
- **Integration** — real PostgreSQL via Testcontainers: capacity race (two parallel
  bookings for the last seat → one `201`, one `409`), queue-code atomicity, RM
  sequence, payment idempotency, stale medical record save → `409`.
- **API contract** — every endpoint's success and each error code, role matrix as a
  table-driven test (each role × each route).
- **End-to-end** — Playwright: login, public booking, check-in, doctor completes
  consultation, pharmacist prepares and marks ready, cashier pays and prints, display
  receives the call in a second tab/context.
- **Security** — IDOR attempts, inactive staff session, expired session, cross-origin
  POST, oversized payloads.
- **Load** — availability endpoint and SSE reconnect behavior.

Definition of done for every endpoint: contract test, role test, validation test,
audit event, and OpenAPI documentation.

---

## 12. Observability and operations

- Structured logs with correlation id; redact clinical fields.
- Metrics: request rate/latency/error rate, login failures, slot-conflict rate,
  active sessions, SSE connections, queue-call latency.
- Alerts: 5xx rate, database connection saturation, backup failure.
- Runbook: rotate DB credentials, restore backup, revoke all sessions, disable a
  compromised staff account.
- Deployment: Docker image, migrations run as a separate step before the app starts,
  zero-downtime rollout, health checks on `/healthz` and `/readyz`.

---

## 13. Work breakdown

### Phase 0 — Decisions (before coding)

- [ ] Choose Option A (Node + Fastify + PostgreSQL) or Option B (Supabase).
- [ ] Choose ORM/query layer: `pg` + SQL migrations, or Prisma.
- [ ] Confirm hosting, database provider, backup policy, and domain.
- [ ] Confirm single-clinic assumption and the Asia/Jakarta timezone.
- [ ] Freeze the API JSON shapes against the current TypeScript types.

### Phase 1 — Foundation

- [ ] Repository/package layout, TypeScript config, linting, CI.
- [ ] Docker Compose for local PostgreSQL.
- [ ] Migration tool and initial schema from `DATABASE.md`.
- [ ] Seed script for demo clinic, staff, patients, bookings, prescriptions,
      invoices, and medical records.
- [ ] Health endpoints and structured logging.
- [ ] Error envelope and validation middleware.

### Phase 2 — Auth and staff

- [ ] Login/logout/me, session table, sliding expiry, rate limits.
- [ ] RBAC middleware and role matrix tests.
- [ ] Staff list/create/deactivate (Super Admin only), server-generated Staff IDs.
- [ ] 2-hour idle session behavior verified with the existing client countdown.

### Phase 3 — Patients, bookings, availability

- [ ] Patient master with atomic No. RM generation and search.
- [ ] Availability endpoint driven by clinic settings.
- [ ] Booking creation with seat allocation, queue codes, patient linkage.
- [ ] Status transitions, cancellation, public booking endpoint + rate limit.
- [ ] Concurrency tests for the last seat and queue code.

### Phase 4 — Prescriptions and invoices

- [ ] Complete-consultation transaction (booking completed + prescription).
- [ ] Prescription queue, notes, batch verification, checklist.
- [ ] Transition to Ready for Pickup also moves the invoice to Ready.
- [ ] Invoice list/detail/payment with discount, cash rule, idempotency.
- [ ] Audit events for every clinical and financial mutation.

### Phase 5 — Medical records

- [ ] Sections B–J schema and enums.
- [ ] Upsert with optimistic concurrency and doctor-only access.
- [ ] Validation of arrays, dates, and text limits.
- [ ] Printing remains client-side; verify no HTML injection in printed fields.

### Phase 6 — Queue calls and realtime

- [ ] Active-call table with a single-active constraint.
- [ ] Publish call, end previous call, broadcast SSE.
- [ ] Display endpoints with masked names and masked queue list.
- [ ] SSE reconnect + polling fallback; test with two browser contexts.
- [ ] Keep the voice preferences device-local (no backend).

### Phase 7 — Frontend integration

- [ ] API client and error handling.
- [ ] Replace store actions with API calls and optimistic updates.
- [ ] Bootstrap/hydrate stores; remove localStorage persistence.
- [ ] Verify print flows still work with server data.
- [ ] Remove the demo reset button or gate it to staging only.

### Phase 8 — Hardening and launch

- [ ] Security checklist complete.
- [ ] Backup/restore drill and runbook.
- [ ] Load test availability and SSE.
- [ ] Staging acceptance with the clinic's real workflow.
- [ ] Production cutover and monitoring.

---

## 14. Acceptance checklist

- [ ] Two simultaneous bookings cannot exceed four seats per slot.
- [ ] Queue codes never repeat within a clinic day; `DV` and `ES` counters are separate.
- [ ] No. RM is unique and never reused.
- [ ] Invalid booking and prescription status transitions return `409`.
- [ ] Cash payment below total is rejected; discount total matches the receipt.
- [ ] Paying the same invoice twice returns the same paid result.
- [ ] A stale medical record save returns `409` instead of overwriting.
- [ ] Inactive staff cannot log in; existing sessions are rejected.
- [ ] Sessions expire after 30 idle minutes, verified against the client countdown.
- [ ] Only `dokter`/`superadmin` can read or write medical records.
- [ ] Display endpoints never return full patient names.
- [ ] A new call replaces the previous one and reaches a second browser tab.
- [ ] Printed ticket, receipt, medical record, and drug stickers match the data.
- [ ] Every mutation appears in the audit log with actor and timestamp.

---

## 15. Open decisions

1. **Stack** — Option A or B (see §2).
2. **ORM** — raw SQL + `node-pg-migrate` or Prisma.
3. **Hosting** — VPS, managed Postgres, or Supabase.
4. **Password policy** — keep minimum 6 (current UI) or raise to 8 and update copy.
5. **Demo reset** — remove from production, keep on staging only.
6. **Backup retention** — daily for how many days, and off-site copy.
7. **Public booking** — keep open to anyone (current behavior) or add a CAPTCHA
   once abuse appears.
8. **Audit retention** — how long clinical and financial audit events are kept.
