-- Skema database Klinik (PostgreSQL 14+)
--
-- Sumber kebenaran bentuk data: src/stores/seed.ts + src/stores/clinic.ts.
-- Prototype saat ini menyimpan semuanya di localStorage (`dv_clinic:*`); file ini
-- adalah target migrasi saat backend dikerjakan, jadi nama kolom dibuat sedekat
-- mungkin dengan field store agar pemetaan API mudah.
--
-- Catatan keamanan:
-- * Password staf WAJIB disimpan sebagai hash (argon2/bcrypt), bukan plaintext
--   seperti DEMO_PASSWORD di prototype. Kolom di bawah sudah menyebut hash.
-- * Data medis (patients, medical_records, prescriptions, invoices) adalah data
--   pribadi sensitif; aktifkan RLS/otorisasi per peran sebelum produksi.
-- * Semua waktu memakai timestamptz (UTC); jam praktik (HH:MM) memakai `time`.

begin;

create extension if not exists pgcrypto; -- gen_random_uuid()

-- ---------------------------------------------------------------------------
-- Enum
-- ---------------------------------------------------------------------------
create type staff_role as enum ('register', 'dokter', 'apoteker', 'superadmin');
create type visit_category as enum ('Kulit', 'Kelamin', 'Estetika');
create type booking_status as enum ('Booked', 'Checked-In', 'In Room', 'Completed');
create type slot_state as enum ('available', 'booked');
create type drug_route as enum ('oral', 'topical', 'compounded', 'skincare');
create type prescription_status as enum ('Pending', 'Compounding', 'Ready for Pickup');
create type prescription_type as enum ('Obat Oral', 'Topikal / Krim Racikan');
create type checkout_stage as enum ('Waiting Pharmacy', 'Ready');
create type invoice_status as enum ('Open', 'Paid');
create type payment_method as enum ('Cash (Tunai)', 'QRIS', 'Debit / Credit Card', 'Bank Transfer');
create type call_destination as enum ('dokter', 'apoteker');
create type call_status as enum ('pending', 'approved', 'rejected');
create type sex_code as enum ('L', 'P');

-- ---------------------------------------------------------------------------
-- Pengaturan klinik (satu baris) — src/stores/settings.ts
-- ---------------------------------------------------------------------------
create table clinic_settings (
  id            smallint primary key default 1 check (id = 1),
  open_time     time not null default '09:00',
  close_time    time not null default '21:00',
  slot_minutes  integer not null default 30 check (slot_minutes between 5 and 240),
  closed_days   smallint[] not null default '{0}', -- 0 = Minggu
  display_code  text not null default '123456',
  updated_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Staf & sesi
-- ---------------------------------------------------------------------------
create table staff (
  id             text primary key, -- Staff ID, cth. NK-0142 (prefix peran + 5 karakter)
  name           text not null,
  role           staff_role not null,
  password_hash  text not null,
  shift          text not null default '',
  active         boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  -- 4–6 karakter setelah tanda hubung: seed lama memakai 4 digit (NK-0142),
  -- generator baru memakai 5 karakter acak (RG-K7M2Q).
  constraint staff_id_format check (id ~ '^[A-Z]{2}-[A-Z0-9]{4,6}$')
);

create index staff_role_idx on staff (role) where active;

-- Sesi workspace berakhir otomatis setelah 30 menit tanpa aktivitas.
create table staff_sessions (
  id             uuid primary key default gen_random_uuid(),
  staff_id       text not null references staff (id) on delete cascade,
  token_hash     text not null unique,
  created_at     timestamptz not null default now(),
  last_seen_at   timestamptz not null default now(),
  expires_at     timestamptz not null,
  revoked_at     timestamptz
);

create index staff_sessions_staff_idx on staff_sessions (staff_id) where revoked_at is null;

-- ---------------------------------------------------------------------------
-- Pasien
-- ---------------------------------------------------------------------------
create table patients (
  rm             text primary key, -- No. RM, format RM-DDMMYY-NNN (cth. RM-031226-007)
  name           text not null,
  birth_place    text not null default '',
  birth_date     date,
  sex            sex_code,
  phone          text not null default '',
  nik            text,
  address        text not null default '',
  occupation     text not null default '',
  marital_status text not null default '',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index patients_name_idx on patients (lower(name));
-- NIK unik bila diisi (NIK kosong disimpan sebagai NULL).
create unique index patients_nik_unique_idx on patients (nik) where nik is not null;

-- No. HP unik; dibandingkan tanpa spasi, titik, atau tanda hubung.
create unique index patients_phone_unique_idx
  on patients (regexp_replace(phone, '[^0-9]', '', 'g'))
  where phone <> '';

-- Riwayat kunjungan ringkas untuk ditampilkan di kartu pasien.
create table patient_past_visits (
  id             bigserial primary key,
  patient_rm     text not null references patients (rm) on delete cascade,
  visited_on     date not null,
  diagnosis      text not null default '',
  note           text not null default '',
  booking_code   text -- kode antrean kunjungan, untuk membuka arsip rekam medis
);

create index patient_past_visits_patient_idx on patient_past_visits (patient_rm, visited_on desc);

-- ---------------------------------------------------------------------------
-- Jadwal & booking
-- ---------------------------------------------------------------------------
create table bookings (
  id                 uuid primary key default gen_random_uuid(),
  code               text not null unique, -- kode antrean, cth. DV-001
  patient_rm         text references patients (rm) on delete set null,
  doctor_id          text references staff (id) on delete set null,
  name               text not null, -- nama saat booking (bisa pasien baru)
  phone              text not null default '',
  category           visit_category not null,
  date               date not null,
  time               time not null,
  status             booking_status not null default 'Booked',
  online             boolean not null default false,
  concern            text,
  allergies          text[] not null default '{}',
  fitzpatrick        text,
  dob                date,
  nik                text,
  gender             sex_code,
  age                integer check (age between 0 and 150),
  profile_incomplete boolean not null default false,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create index bookings_date_time_idx on bookings (date, time);
create index bookings_patient_idx on bookings (patient_rm);

-- Satu jam praktik menampung 4 pasien (SLOT_CAPACITY di lib/queue.ts).
create table practice_slots (
  date       date not null,
  time       time not null,
  state      slot_state not null default 'available',
  capacity   integer not null default 4 check (capacity > 0),
  updated_at timestamptz not null default now(),
  primary key (date, time)
);

-- ---------------------------------------------------------------------------
-- Katalog obat & persediaan
-- ---------------------------------------------------------------------------
create table drug_catalog (
  id           bigserial primary key,
  name         text not null,
  route        drug_route not null,
  dosage       text not null default '',
  application  text not null default '',
  price        integer not null default 0 check (price >= 0),
  active       boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- Nama obat unik tanpa membedakan huruf besar/kecil.
create unique index drug_catalog_name_lower_idx on drug_catalog (lower(name));

create table stock_items (
  drug_id       bigint primary key references drug_catalog (id) on delete cascade,
  count         integer not null default 0 check (count >= 0),
  unit          text not null default 'unit',
  threshold     integer not null default 20 check (threshold >= 0),
  updated_at    timestamptz not null default now()
);

-- Jejak setiap penambahan/perubahan stok (addStock / saveStockEntry).
create table stock_movements (
  id            bigserial primary key,
  drug_id       bigint not null references drug_catalog (id) on delete cascade,
  delta         integer not null,
  count_after   integer not null check (count_after >= 0),
  reason        text not null default '',
  staff_id      text references staff (id) on delete set null,
  created_at    timestamptz not null default now()
);

create index stock_movements_drug_idx on stock_movements (drug_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Resep & serah obat
-- ---------------------------------------------------------------------------
create table prescriptions (
  id             uuid primary key default gen_random_uuid(),
  booking_code   text not null, -- kode kunjungan (FK lunak: booking bisa diarsipkan)
  patient_rm     text references patients (rm) on delete set null,
  doctor_id      text references staff (id) on delete set null,
  status         prescription_status not null default 'Pending',
  type           prescription_type not null,
  arrival        time not null default '00:00',
  notes          text,
  batch_verified boolean not null default false,
  expiry_date    date,
  checked_items  text[] not null default '{}', -- nama obat yang sudah dicek apoteker
  called_at      time,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index prescriptions_booking_idx on prescriptions (booking_code);
create index prescriptions_status_idx on prescriptions (status);

create table prescription_items (
  id               bigserial primary key,
  prescription_id  uuid not null references prescriptions (id) on delete cascade,
  drug_id          bigint references drug_catalog (id) on delete set null,
  name             text not null, -- snapshot nama obat saat diresepkan
  route            drug_route not null,
  dosage           text not null default '',
  application      text not null default '',
  qty              integer not null check (qty > 0),
  notes            text
);

create index prescription_items_rx_idx on prescription_items (prescription_id);

-- ---------------------------------------------------------------------------
-- Rekam medis (SOAP + dermatologi/venereologi/estetika)
-- ---------------------------------------------------------------------------
create table medical_records (
  id                     uuid primary key default gen_random_uuid(),
  booking_code           text not null unique,
  patient_rm             text references patients (rm) on delete set null,
  doctor_id              text references staff (id) on delete set null,
  -- SOAP ringkas
  soap_subjective        text not null default '',
  soap_objective         text not null default '',
  soap_assessment        text not null default '',
  soap_plan              text not null default '',
  -- B. Anamnesis
  chief_complaint        text not null default '',
  present_illness        text not null default '',
  past_history           text not null default '',
  family_history         text not null default '',
  allergies              text not null default '',
  current_meds           text not null default '',
  current_medications    jsonb not null default '[]'::jsonb, -- [{name,dose,frequency,notes}]
  -- C. Pemeriksaan fisik umum
  general_condition      text not null default '',
  consciousness          text not null default '',
  consciousness_note     text not null default '',
  blood_pressure         text not null default '',
  pulse                  text not null default '',
  temperature            text not null default '',
  respiratory_rate       text not null default '',
  weight                 text not null default '',
  height                 text not null default '',
  general_notes          text not null default '',
  -- D. Dermatologi
  lesion_location        text not null default '',
  lesion_distribution    text not null default '',
  lesion_morphology      text not null default '',
  lesion_character       text not null default '',
  skin_description       text not null default '',
  adnexa                 text[] not null default '{}',
  derm_support           text[] not null default '{}',
  body_map               text[] not null default '{}',
  -- E. Venereologi
  venereal_history       text not null default '',
  venereal_symptoms      text[] not null default '{}',
  genital_exam           text not null default '',
  venereal_support       text[] not null default '{}',
  venereal_result        text not null default '',
  -- F. Estetika
  aesthetic_goals        text not null default '',
  skin_type              text not null default '',
  aesthetic_findings     text[] not null default '{}',
  fitzpatrick            text not null default '',
  aesthetic_score        text not null default '',
  aesthetic_history      text not null default '',
  clinical_photo_flag    text not null default '',
  aesthetic_assessment   text not null default '',
  aesthetic_plan         text not null default '',
  -- G. Diagnosis
  primary_diagnosis      text not null default '',
  secondary_diagnosis    text not null default '',
  icd10                  text not null default '',
  diagnosis_type         text not null default '',
  -- H. Pemeriksaan penunjang
  support_exam_results   text not null default '',
  -- I. Terapi & tatalaksana
  therapy                text not null default '',
  education              text not null default '',
  -- J. Rencana kontrol & pengesahan
  follow_up_date         date,
  follow_up_plan         text not null default '',
  signature              text, -- data URL kanvas (pindahkan ke object storage saat produksi)
  signed_at              timestamptz,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);

create index medical_records_patient_idx on medical_records (patient_rm, created_at desc);

create table medical_therapy_items (
  id               bigserial primary key,
  medical_record_id uuid not null references medical_records (id) on delete cascade,
  kind             text not null check (kind in ('Obat', 'Tindakan')),
  name             text not null,
  qty              integer not null default 1 check (qty > 0),
  instruction      text not null default ''
);

create table medical_record_photos (
  id               bigserial primary key,
  medical_record_id uuid not null references medical_records (id) on delete cascade,
  storage_path     text not null, -- nama berkas di object storage
  created_at       timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Tagihan & pembayaran (dibayar di meja apotek)
-- ---------------------------------------------------------------------------
create table invoices (
  id                uuid primary key default gen_random_uuid(),
  invoice_no        text not null unique, -- cth. INV-2026-0114
  booking_code      text not null,
  patient_rm        text references patients (rm) on delete set null,
  stage             checkout_stage not null default 'Waiting Pharmacy',
  status            invoice_status not null default 'Open',
  discount_percent  numeric(5,2) not null default 0
                    check (discount_percent between 0 and 100),
  total             integer not null default 0 check (total >= 0),
  method            payment_method,
  tendered          integer check (tendered >= 0),
  paid_at           timestamptz,
  paid_by_staff_id  text references staff (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint invoices_paid_requires_method check (status = 'Open' or method is not null)
);

create index invoices_status_idx on invoices (status, stage);
create index invoices_booking_idx on invoices (booking_code);

create table invoice_items (
  id          bigserial primary key,
  invoice_id  uuid not null references invoices (id) on delete cascade,
  label       text not null,
  qty         integer not null check (qty > 0),
  unit_price  integer not null check (unit_price >= 0)
);

create index invoice_items_invoice_idx on invoice_items (invoice_id);

-- ---------------------------------------------------------------------------
-- Panggilan pasien (front desk → validasi dokter → layar antrean)
-- ---------------------------------------------------------------------------
create table call_requests (
  id            uuid primary key default gen_random_uuid(),
  booking_code  text not null,
  name          text not null,
  point         call_destination not null,
  status        call_status not null default 'pending',
  reason        text,
  requested_by  text not null default '',
  validated_by  text references staff (id) on delete set null,
  requested_at  timestamptz not null default now(),
  decided_at    timestamptz
);

create index call_requests_status_idx on call_requests (status, requested_at);

-- Panggilan yang sudah tayang di layar antrean (panggilan aktif + riwayat).
create table call_events (
  id             bigserial primary key,
  booking_codes  text[] not null,
  patients       jsonb not null default '[]'::jsonb, -- [{code,name}]
  point          call_destination not null,
  called_at      timestamptz not null default now(),
  called_by      text references staff (id) on delete set null
);

create index call_events_called_idx on call_events (called_at desc);

commit;
