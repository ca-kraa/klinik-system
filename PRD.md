You are a senior product designer + Astro/frontend engineer. Build a complete, high-craft, production-ready prototype of a modern private Dermatology, Venereology & Aesthetic Clinic (Klinik Kulit, Kelamin & Estetika). Single practicing doctor. Follow every specification literally. Do not add features or screens that are not requested. Build every view to 100% — no placeholders, no TODOs.

=================================================================
0. STACK, ARCHITECTURE & FILE STRUCTURE
=================================================================
Stack (use these exact versions/families — do not substitute):
- Astro (latest stable, v5+) with `output: 'static'` and TypeScript strict mode.
- React 19 islands via `@astrojs/react` — only for interactive UI. Static chrome (nav, footer, sidebar, top bar) stays as `.astro` components (zero JS).
- Tailwind CSS v4 via the `@tailwindcss/vite` Vite plugin (NOT the deprecated `@astrojs/tailwind` integration). All design tokens defined in `src/styles/global.css` inside `@theme { ... }`. No `tailwind.config.js`.
- Nanostores + `@nanostores/persistent` for cross-page state, backed by `localStorage` (key prefix `dv_clinic:`). Zustand is NOT allowed.
- `@astrojs/client-router` (View Transitions) for smooth SPA-like navigation that preserves island state and inline scripts.
- `lucide-react` for icons inside React islands; raw inline SVG for `.astro` chrome.
- Fonts: `Plus Jakarta Sans` + `JetBrains Mono` from Google Fonts, loaded in the root layout.

Required scaffold — create exactly this tree:

```
dv-clinic/
├── astro.config.mjs
├── package.json
├── tsconfig.json
├── src/
│   ├── styles/
│   │   └── global.css                 // @theme tokens + base + print styles
│   ├── layouts/
│   │   ├── PublicLayout.astro         // Public nav + footer + preview switcher
│   │   ├── AuthLayout.astro           // centered login shell
│   │   └── WorkspaceLayout.astro      // sidebar + topbar + slot
│   ├── components/
│   │   ├── ui/                        // Button.astro, Card.astro, Badge.astro, Input.astro, Select.astro, Textarea.astro, Table.astro, EmptyState.astro
│   │   ├── ui/react/                  // Modal.tsx, Drawer.tsx, Toast.tsx, Segmented.tsx, StatusPill.tsx
│   │   ├── public/                    // Hero.astro, PulseStrip.astro, DoctorProfile.astro, Footer.astro
│   │   ├── public/react/              // SlotGrid.tsx, BookingDrawer.tsx, BookingStatusModal.tsx, PreviewSwitcher.tsx
│   │   ├── auth/react/                // LoginCard.tsx
│   │   └── workspace/
│   │       ├── Sidebar.astro
│   │       ├── Topbar.astro
│   │       ├── register/RegisterView.tsx
│   │       ├── dokter/DokterView.tsx
│   │       ├── apoteker/ApotekerView.tsx
│   │       └── kasir/KasirView.tsx
│   ├── stores/
│   │   ├── clinic.ts                  // persistent atoms: bookings, prescriptions, invoices, uiState
│   │   └── seed.ts                    // seed data (single source of truth)
│   ├── lib/
│   │   ├── format.ts                  // formatIDR, formatTime, maskName, maskNik
│   │   └── queue.ts                   // generateQueueCode, positionOf
│   └── pages/
│       ├── index.astro
│       ├── staff-portal.astro
│       └── workspace/
│           ├── register.astro
│           ├── dokter.astro
│           ├── apoteker.astro
│           └── kasir.astro
```

Required config snippets (do not deviate).

`astro.config.mjs`:

```js
import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';
export default defineConfig({
  integrations: [react()],
  vite: { plugins: [tailwindcss()] },
});
```

Top of `src/styles/global.css`:

```css
@import "tailwindcss";

@theme {
  --color-bg: #F8F7F4;
  --color-surface: #FFFFFF;
  --color-surface-alt: #F1EFEA;
  --color-border: #E2DFD7;
  --color-ink: #1F1D1A;
  --color-muted: #6E6A63;
  --color-brand: #6B4C35;
  --color-brand-hover: #543B28;
  --color-sand: #EFE9E1;
  --color-sand-ink: #4A3423;
  --color-ok-bg: #EBF2EE;   --color-ok-ink: #3F624D;
  --color-warn-bg: #F9F0E1; --color-warn-ink: #8A5A19;
  --color-danger-bg: #F9EAE7; --color-danger-ink: #8C3B2B;

  --font-sans: "Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif;
  --font-mono: "JetBrains Mono", ui-monospace, monospace;

  --radius-sm: 6px;
  --radius-md: 8px;
  --shadow-hairline: 0 1px 2px rgba(31,29,26,0.04);
}
```

Every color, radius, and font in the app must come from these tokens. Never use default Tailwind palette (`bg-blue-500`, `text-purple-600`, `rounded-full`, `shadow-lg`, `bg-gradient-*`, `backdrop-blur-*`, `ring-*`). No exceptions.

=================================================================
1. STATE MODEL & SEED DATA (use this EXACT data — do not invent names)
=================================================================
ONLY ONE DOCTOR practices at this clinic:

```ts
export const DOCTOR = {
  id: "d1",
  name: "dr. Nadine Kusuma, Sp.DVE",
  title: "Spesialis Dermatologi, Venereologi & Estetika",
  initials: "NK",
  room: "Suite 01",
  bio: "Praktik dermatologi medis, venereologi dengan protokol privasi, dan estetika berbasis bukti.",
  hours: "09:00 – 21:00",
  services: ["Konsultasi Kulit", "Konsultasi Kelamin / Privasi", "Tindakan Estetika"],
};
```

Time slots for the doctor (uniform 30-minute grid): `["09:30","10:00","10:30","11:00","13:00","13:30","14:00","15:30","16:00","16:30","18:00","19:00"]`. Slot states: `available | booked | selected`. Seed 3 slots as booked per day.

Seed bookings (8, spanning today's queue — all assigned to doctor d1):

```
DV-001 · Sari Wulandari  · 0812xxxxx21 · Kulit     · 09:30 · Checked-In
DV-002 · Budi Santoso    · 0813xxxxx44 · Kelamin   · 10:00 · Booked
ES-003 · Maya Anggraini  · 0815xxxxx90 · Estetika  · 10:30 · In Room
DV-004 · Rina Kartika    · 0817xxxxx12 · Kulit     · 11:00 · Booked
ES-005 · Dinda Pratiwi   · 0819xxxxx07 · Estetika  · 13:00 · Checked-In
DV-006 · Agus Setiawan   · 0812xxxxx55 · Kelamin   · 13:30 · Booked
DV-007 · Fitri Handayani · 0813xxxxx88 · Kulit     · 15:30 · Completed
ES-008 · Nadia Putri     · 0815xxxxx33 · Estetika  · 16:00 · Booked
```

Visit categories: `Kulit` | `Kelamin` | `Estetika`. Queue code prefix: `DV-` for Kulit/Kelamin, `ES-` for Estetika.

Seed e-prescriptions (3 for pharmacy):

```
Rx-01 · DV-003 Maya Anggraini  · d1 · ["Krim Malam Racikan", "Sunscreen SPF 50"] · Pending
Rx-02 · DV-001 Sari Wulandari  · d1 · ["Doxycycline 100mg", "Ketoconazole 2% Cream"] · Compounding
Rx-03 · ES-005 Dinda Pratiwi   · d1 · ["Tretinoin 0.05% Cream"] · Ready for Pickup
```

Drug/formula catalog (used by e-prescription builder): `Doxycycline 100mg` (oral), `Ketoconazole 2% Cream` (topical), `Tretinoin 0.05% Cream` (topical), `Krim Malam Racikan` (compounded, topical), `Sunscreen SPF 50` (skincare), `Hydroquinone 4%` (topical, allergen), `Cetirizine 10mg` (oral), `Clindamycin 1% Gel` (topical).

Billing seed — at least 2 patients ready for checkout, each with: consultation fee + 1 procedure + 2–3 pharmacy line items + admin fee. Sample pricing (IDR): Konsultasi Sp.DVE Rp 250.000; Laser Toning Rp 1.200.000; Chemical Peeling Rp 650.000; Krim Malam Racikan Rp 180.000; Sunscreen SPF 50 Rp 220.000; Doxycycline 100mg Rp 45.000; Admin Rp 25.000.

All stores persistent with `@nanostores/persistent` using localStorage. On first boot, hydrate from seed. Add a "Reset demo data" action in the workspace sidebar footer.

=================================================================
2. VISUAL DIRECTION & ANTI-AI-SLOP RULES
=================================================================
Aesthetic philosophy: architectural boutique clinic minimalism — warm timber, travertine stone, natural plaster — fused with Linear's precision and Swiss editorial typography. Calm, private, hygienic, trustworthy, effortlessly functional.

Hard rules:
- Border radii: ONLY `rounded-sm` (6px) and `rounded-md` (8px). Never `rounded-full` except for status dots and avatars. Never `rounded-lg`/`rounded-xl`.
- Borders: always `border border-border` (1px). Focus ring: `focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg`.
- Shadows: only `shadow-hairline` on cards/modals. Nothing else.
- Banned: purple/blue/pink/neon gradients, glassmorphism, `backdrop-blur`, floating blobs, 3D medical illustrations, stock photos, bubble pill containers, excessive shadows, emoji as icons.
- Typography: Plus Jakarta Sans for UI (letter-spacing -0.02em on headings h1–h3). JetBrains Mono for ALL numerals — queue IDs, times, prices, stock counts, timestamps, invoice lines — with `tabular-nums`. Prices always `formatIDR()` producing `Rp 250.000`.
- Generous whitespace. Spacing scale: 4/8/12/16/24/32/48/64. Content max-width 1280px in workspace, 1100px on public.
- Buttons: primary = `bg-brand text-white hover:bg-brand-hover`, radius `rounded-sm`, height 40px (sm 32px, lg 48px). Secondary = `bg-surface border border-border text-ink`. Ghost = text only. No shadow on buttons.
- Inputs: `bg-surface border border-border rounded-sm h-10 px-3 text-ink placeholder:text-muted focus:border-brand`.

=================================================================
3. PAGE-BY-PAGE SPECIFICATIONS
=================================================================

### PAGE 1 — `src/pages/index.astro` (PUBLIC LANDING & BOOKING)

Layout: `PublicLayout` (public nav + footer + preview switcher). Static chrome in `.astro`, interactive pieces as React islands with `client:load`.

Top nav (`.astro`, no JS): left = wordmark `KLINIK AURA` + a 20px solid `bg-brand` square emblem; right = live status badge (`● Clinic Open • 09:00 – 21:00` — sage dot, `text-ok-ink bg-ok-bg`) and outline button `Check Booking Status` that triggers `<BookingStatusModal />` (use a tiny script to toggle — or make the whole nav island `client:visible`).

CRITICAL: NO "Admin Login" / "Staff" / "Login" in the nav.

Hero (compact, left-aligned, max-w 1100px):
- H1: "Dermatology, venereology, and aesthetic medicine — delivered with discretion."
- Sub: one sentence on confidential care + evidence-based aesthetics.
- CTA: primary `Book Appointment` (scrolls to slots) + ghost `Pelajari Layanan`.

Clinic Pulse strip (below hero, `bg-surface-alt border border-border rounded-md`): monospace horizontal text: `Est. wait 14 min · Suite 01 active · 2 walk-in slots left`.

Doctor profile + schedule (the main focus):
- Single, prominent editorial card (`bg-surface border border-border rounded-md p-8`): monogram avatar (64px square, `bg-surface-alt text-brand font-semibold`), doctor name + title, 1-line bio, room badge `Suite 01`, hours `09:00 – 21:00`, and three inline service tags (`Konsultasi Kulit`, `Konsultasi Kelamin / Privasi`, `Tindakan Estetika`).
- Day filter segmented control: `Today` | `Tomorrow` | `This Week`. Must actually switch the slot set (generate different bookings per day).
- Slot grid: rectangular blocks of 30-min slots. Available = `bg-surface border border-border`; booked = `bg-surface-alt text-muted line-through cursor-not-allowed`; selected = `bg-brand text-white`; hover available = `bg-sand`. Clicking an available slot opens `<BookingDrawer />`.

`<BookingDrawer />` (React island, right slide-over, 480px, `bg-surface border-l border-border`, plain scrim `bg-ink/25` — no blur):
- Step indicator 1-2-3.
- Step 1 — Summary: doctor, room, date, time, privacy guarantee note ("Data Anda dilindungi. Kunjungan privasi tidak ditampilkan di layar antrean publik."). Button `Lanjut`.
- Step 2 — Form: Full Name, WhatsApp Number, Date of Birth, NIK, Visit Type segmented (`Konsultasi Kulit` | `Konsultasi Kelamin / Privasi` | `Tindakan Estetika`), optional concern textarea. Inline `text-danger-ink` validation. Button `Konfirmasi Booking`.
- Step 3 — Digital Queue Ticket: monospace receipt card with big Queue Code (`DV-007` or `ES-008` — auto-increment per prefix), date/time, doctor, room, arrival instructions, 96px QR placeholder (1px border + inline SVG pattern), and a `Unduh / Cetak Tiket` button → `window.print()` (print-scoped styling in `global.css` under `@media print`).
- On confirm: chosen slot becomes `booked` in the store, new booking appears in Register.

Footer (`.astro`): 3 columns (address, WhatsApp concierge, operating hours).

Hidden staff access: `System v2.4` muted text bottom-right → small inline link `Staff access →` to `/staff-portal`. Also: clicking the footer emblem 3× navigates to `/staff-portal`. Uses `<a href="/staff-portal">` (Astro routing — no hash).

`<PreviewSwitcher />` (React island, fixed bottom-right, 44px tall, `bg-surface border border-border rounded-sm shadow-hairline`): 6 small links to `/`, `/staff-portal`, `/workspace/register`, `/workspace/dokter`, `/workspace/apoteker`, `/workspace/kasir`. Active page = `bg-brand text-white`. Must not overlap primary CTAs at 390px.

### PAGE 2 — `src/pages/staff-portal.astro` (HIDDEN LOGIN)

Layout: `AuthLayout`. Full viewport `bg-bg` with faint architectural grid (`repeating-linear-gradient` in `global.css` at 6% border opacity, 48px cells).

Centered card: `bg-surface border border-border rounded-md p-8 max-w-[400px] w-full`.

Header: eyebrow `Internal Clinical Operations` (uppercase, tracking-wide, `text-muted`), title `Authorized Personnel Only`.

Inputs: Staff ID or Email, Password (with eye toggle that actually flips `type`). Primary `Sign In to Workspace` button (`bg-brand` full width) → `navigate('/workspace/register')`.

Below form: divider + `Demo Quick-Access` strip with 4 outline chips: `Register` | `Dokter Utama` | `Apoteker` | `Kasir` — each links to its workspace page. Astro anchors work; no JS needed if using `<a>`.

### PAGE 3 — Workspace (`src/pages/workspace/*.astro`)

Layout: `WorkspaceLayout.astro`.

- Fixed 240px sidebar (`bg-surface-alt border-r border-border`): clinic emblem, 4 nav items (`Register`, `Dokter Utama`, `Apoteker`, `Kasir`) with lucide icons — active state = `bg-surface text-ink border-l-2 border-brand`; bottom staff block (monogram, name `dr. Nadine Kusuma`, role `Dokter Utama`, `Shift: Pagi · 08:00–16:00`), `Reset demo data` ghost button, `Sign out` → `/staff-portal`.
- Top bar (64px, `bg-surface border-b border-border`): contextual page title, live clock (`font-mono`), `● On shift` badge (`text-ok-ink bg-ok-bg`).
- Main content: max-w 1280px, p-6 sm:p-8.

--- PAGE 3a: `/workspace/register` — Register / Front-Desk ---

Single island `<RegisterView client:load />`.

- KPI strip (4 cards): `Total Bookings Today`, `Checked-In / Waiting`, `In Consultation`, `Walk-In Slots Left`. Big mono number + muted label.
- Quick actions: `+ Register Walk-In Patient` (opens a slide-over with the same Step-2 form + auto-assigned queue code) and a `Verify Online Booking Code` search input (input `DV-001` filters/highlights row; invalid → inline error).
- Live queue table: columns `Queue ID` (mono) | `Patient` (per-row eye toggle that masks name to `S**** W*******` — for `Kelamin` visits by default — toggle works) | `Phone` | `Visit Type` | `Time` | `Status` pill | `Actions`.
- Status pills: Booked = `bg-surface-alt text-muted`; Checked-In = `bg-ok-bg text-ok-ink`; In Room = `bg-warn-bg text-warn-ink`; Completed = `bg-ok-bg text-ok-ink opacity-60`.
- Actions mutate the store and re-render: `Check In` (Booked→Checked-In), `Call to Room` (Checked-In→In Room), `Cancel` (removes with inline confirm). Disable invalid actions.

--- PAGE 3b: `/workspace/dokter` — Dokter Utama ---

Single island `<DokterView client:load />`. Split pane.

LEFT (320px, `border-r border-border`): "My Waiting List" — checked-in patients in queue order. Active card has `border-2 border-brand`. Each card: name, queue ID, visit tag (`Kulit` / `Kelamin` / `Estetika`), time.

RIGHT:
- Patient header banner (`bg-surface-alt border border-border rounded-md p-6`): name, age, gender, masked NIK, `Fitzpatrick III`, allergy chips (`text-danger-ink bg-danger-bg`): `Alergi: Hidroquinon`, `Alergi: Sulfa`. `Riwayat Kunjungan` toggle expands 2 past visits.
- SOAP editor: four labeled bordered textareas — `S — Subjective / Keluhan`, `O — Objective / Status Dermatologis & Lokalis`, `A — Assessment / Diagnosa (ICD-10)` (with hint chip e.g. `L70.0 Acne vulgaris`), `P — Plan & Tindakan Klinis` (quick-insert chips: `Chemical Peeling`, `Laser Nd:YAG`, `Kauterisasi`, `Injeksi Intralesi` that append to the textarea).
- E-Prescription builder: `+ Tambah Obat` opens a picker populated from the drug catalog (name, type, dosage, application rule, qty, notes). Each added row shows `Etiket Biru (Obat Luar)` vs `Etiket Putih (Obat Dalam)` based on route, with edit/remove. Button disabled if no items.
- Footer action: `Complete Consultation & Send to Pharmacy` (`bg-brand`, full width on mobile) → patient → Completed, prescription pushed to apoteker store, success toast.

--- PAGE 3c: `/workspace/apoteker` — Apoteker ---

Single island `<ApotekerView client:load />`.

Main (left 60%): incoming e-prescription list — queue number (mono), patient, doctor (`dr. Nadine Kusuma, Sp.DVE`), prescription type (`Obat Oral` / `Topikal / Krim Racikan`), arrival time, status pill (`Pending` / `Compounding` / `Ready for Pickup`).

Detail (right 40%, on select):
- Interactive checklist of items (checkbox per med), exact application instruction, etiket label, stock availability badge (`Available` / `Stok Rendah` in danger colors).
- Preparation notes textarea + `Batch & expiry verified` toggle (works).
- Progression: `Start Preparing / Racik` (Pending→Compounding) → `Mark Ready & Notify Cashier` (Compounding→Ready, and the item appears in Kasir's pending checkout).

Sidebar: `Stock Watchlist` — 6 fast-moving items with mono counts; < 20 flagged `Stok Rendah` in `text-danger-ink bg-danger-bg`.

--- PAGE 3d: `/workspace/kasir` — Kasir ---

Single island `<KasirView client:load />`.

- Pending checkout queue on the left: patients whose consult + procedure + pharmacy are ready; selecting populates the invoice.
- Itemized invoice card (receipt aesthetic, mono amounts right-aligned):
  - `Konsultasi Spesialis` fee
  - Procedures, one line each (`Laser Toning`, `Chemical Peeling`, `Biopsi / Tindakan Medis`)
  - Pharmacy items: qty × unit price
  - `Biaya Admin`
  - Divider, `Subtotal`, discount line, `Total` (larger mono weight).
- Discount toggle: `Promo / Paket Estetika / Diskon Member` → applies seeded 10%, recalculates live.
- Payment method cards (4, grid 2×2): `Cash (Tunai)` | `QRIS` | `Debit / Credit Card` | `Bank Transfer` (selected = `border-brand bg-sand`).
- If Cash: `Uang Diterima` input → live `Kembalian` in mono; `Confirm` disabled if tendered < total.
- `Confirm Payment & Issue Receipt` → opens printable invoice modal (clinic header, invoice no., line items, method, cashier, timestamp) with `Cetak` → `window.print()`.

=================================================================
4. INTERACTION CONTRACT (every item MUST be functional — verify before finishing)
=================================================================
1. Day filter on landing switches slot data for Today/Tomorrow/This Week.
2. Clicking an available slot selects it (brand) and opens the drawer; only one slot selected at a time.
3. Booking drawer navigates 1→2→3, validates Step 2, generates a unique queue code, and writes to the persistent store (slot becomes booked, booking appears in Register).
4. Booking Status modal accepts a seeded code and shows queue position + room; unknown code → inline error.
5. Hidden staff triggers (System v2.4 link + footer emblem ×3) route to `/staff-portal`.
6. Quick-access chips on login navigate to each of the 4 workspace pages.
7. Sidebar nav highlights the active page based on `Astro.url.pathname`.
8. Every queue action button (Check In, Call to Room, Cancel) mutates the store and re-renders.
9. Privacy mask eye toggle per row works independently.
10. Walk-in drawer creates a new row with an auto-incremented code.
11. Doctor: selecting a waiting patient sets them active; SOAP textareas persist per patient; quick-insert chips append; prescription builder adds/removes items.
12. `Complete Consultation & Send to Pharmacy` moves patient → Completed and creates an Apoteker item.
13. Apoteker: checklist, batch toggle, both status buttons work; `Mark Ready` propagates to Kasir.
14. Kasir: selecting a patient loads the invoice; discount toggle recalculates; method selection updates panel; cash change live; confirm opens receipt modal.
15. State persists across page navigation and full reload via localStorage (nanostores persistent).

=================================================================
5. BUILD ORDER (follow strictly)
=================================================================
1. Scaffold: `npm create astro@latest`, add `@astrojs/react`, `@tailwindcss/vite`, `lucide-react`, `nanostores`, `@nanostores/persistent`, `@astrojs/client-router`. Write `astro.config.mjs` and `global.css` @theme tokens.
2. `src/stores/seed.ts` + `src/stores/clinic.ts` (persistent atoms: bookings, prescriptions, invoices, uiState).
3. `src/lib/format.ts` (`formatIDR`, `formatTime`, `maskName`, `maskNik`) + `src/lib/queue.ts`.
4. UI primitives in `components/ui/` (Button, Card, Badge, Input, Table, EmptyState) + React Modal/Drawer/Toast/Segmented/StatusPill.
5. Layouts: `PublicLayout`, `AuthLayout`, `WorkspaceLayout` (+ `Sidebar.astro`, `Topbar.astro`).
6. `index.astro` (nav, hero, pulse, doctor profile) + `SlotGrid.tsx` + `BookingDrawer.tsx` + `BookingStatusModal.tsx` + `PreviewSwitcher.tsx`.
7. `staff-portal.astro` + `LoginCard.tsx`.
8. `/workspace/register` + `RegisterView.tsx`.
9. `/workspace/dokter` + `DokterView.tsx`.
10. `/workspace/apoteker` + `ApotekerView.tsx`.
11. `/workspace/kasir` + `KasirView.tsx`.
12. Polish: hover/focus states, empty states, responsive (sidebar collapses to icon rail < 900px; drawers full-width < 640px), print stylesheet (`@media print`) for queue ticket + Kasir receipt.

=================================================================
6. ACCEPTANCE CRITERIA — verify before finishing
=================================================================
- [ ] `npm install && npm run dev` runs with no errors; all 6 routes reachable.
- [ ] Only ONE doctor (`dr. Nadine Kusuma, Sp.DVE`) — no other names invented.
- [ ] Seed data from Section 1 used verbatim (queue codes, patient names, drug catalog, IDR prices).
- [ ] Zero default Tailwind palette colors, zero gradients, zero `backdrop-blur`, zero `rounded-full` (except status dots), zero shadow other than `shadow-hairline`.
- [ ] All borders 1px; all radii 6px or 8px; all numeric text uses `font-mono tabular-nums`.
- [ ] State persists across page navigation and full reload (test: create a booking → go to Register → refresh → row still there).
- [ ] All 15 items in the Interaction Contract work.
- [ ] No `Admin Login`/`Staff` button in public nav.
- [ ] Mobile at 390px: no horizontal scroll, no overlapping fixed elements, sidebar collapses cleanly.
- [ ] `window.print()` on queue ticket and Kasir receipt produces a clean monochrome printout.
- [ ] No `console.log` left in shipped code.

Now scaffold the Astro project and build every file completely.
