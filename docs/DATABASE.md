# Database Schema — Klinik Badag

Status: planning document. Nothing here has been executed yet.
Companion document: [`BACKEND.md`](./BACKEND.md).

Target: **PostgreSQL 15+**, single clinic, timezone `Asia/Jakarta`.
The DDL below is the reference schema for the first migration. It is written to be
executed as one migration file, then extended by later migrations.

---

## 1. Conventions

- IDs: `uuid` (`gen_random_uuid()`) for transactional rows; human-facing codes
  (`RM-0001`, `DV-001`, `INV-2026-0114`, Staff ID) are separate unique columns.
- Dates: `date` for visit/schedule dates; `time` for slot times (no timezone,
  interpreted as WIB); `timestamptz` for events and audit timestamps.
- Money: `integer` rupiah. No decimals, no floats.
- Free text: `text` with length checks where the UI has limits.
- Enums use the exact UI labels so the API can pass values through unchanged.
- Every mutable table carries `created_at` / `updated_at`; `updated_at` is maintained
  by a trigger.
- Deletion policy: bookings and invoices are never hard-deleted in production;
  cancellation is a status. Clinical and financial records are retained.
- `clinic.id` is fixed to `1` for this phase. Multi-clinic support would add a
  `clinic_id` to every table and a composite unique key.

---

## 2. Entity relationship diagram

```mermaid
erDiagram
  CLINIC ||--o{ STAFF : employs
  CLINIC ||--o{ BOOKING : schedules
  CLINIC ||--o{ ACTIVE_CALL : shows
  PATIENT ||--o{ BOOKING : attends
  PATIENT ||--o{ BOOKING_HISTORY : has
  BOOKING ||--o| PRESCRIPTION : produces
  PRESCRIPTION ||--o{ PRESCRIPTION_ITEM : contains
  PRESCRIPTION_ITEM ||--o{ PRESCRIPTION_CHECK : checked
  BOOKING ||--o| INVOICE : billed
  INVOICE ||--o{ INVOICE_ITEM : contains
  BOOKING ||--o| MEDICAL_RECORD : documents
  BOOKING ||--o{ ACTIVE_CALL : called
  STAFF ||--o{ STAFF_SESSION : authenticates
  STAFF ||--o{ AUDIT_EVENT : acts
```

---

## 3. Enums

```sql
CREATE TYPE staff_role AS ENUM ('register', 'dokter', 'apoteker', 'kasir', 'superadmin');

CREATE TYPE sex_code AS ENUM ('L', 'P');

CREATE TYPE visit_category AS ENUM ('Kulit', 'Kelamin', 'Estetika');

CREATE TYPE booking_status AS ENUM ('Booked', 'Checked-In', 'In Room', 'Completed', 'Cancelled');

CREATE TYPE drug_route AS ENUM ('oral', 'topical', 'compounded', 'skincare');

CREATE TYPE rx_type AS ENUM ('Obat Oral', 'Topikal / Krim Racikan');

CREATE TYPE rx_status AS ENUM ('Pending', 'Compounding', 'Ready for Pickup');

CREATE TYPE invoice_stage AS ENUM ('Waiting Pharmacy', 'Ready');

CREATE TYPE invoice_status AS ENUM ('Open', 'Paid');

CREATE TYPE payment_method AS ENUM (
  'Cash (Tunai)',
  'QRIS',
  'Debit / Credit Card',
  'Bank Transfer'
);

CREATE TYPE call_destination AS ENUM ('dokter', 'apoteker');

CREATE TYPE general_condition AS ENUM ('Baik', 'Sedang', 'Lemah');

CREATE TYPE consciousness AS ENUM ('Compos mentis', 'Lainnya');

CREATE TYPE skin_type AS ENUM ('Normal', 'Berminyak', 'Kering', 'Kombinasi', 'Sensitif');

CREATE TYPE fitzpatrick AS ENUM ('I', 'II', 'III', 'IV', 'V', 'VI');

CREATE TYPE clinical_photo AS ENUM ('Ada', 'Tidak');

CREATE TYPE diagnosis_type AS ENUM ('Kerja', 'Final');
```

---

## 4. Tables

### 4.1 Clinic settings (single row)

```sql
CREATE TABLE clinic (
  id            smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  name          text        NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 120),
  address       text        NOT NULL DEFAULT '',
  whatsapp      text        NOT NULL DEFAULT '',
  timezone      text        NOT NULL DEFAULT 'Asia/Jakarta',
  open_time     time        NOT NULL DEFAULT '09:00',
  close_time    time        NOT NULL DEFAULT '21:00',
  slot_minutes  smallint    NOT NULL DEFAULT 30
                            CHECK (slot_minutes IN (15, 30, 45, 60)),
  slot_capacity smallint    NOT NULL DEFAULT 4 CHECK (slot_capacity BETWEEN 1 AND 20),
  closed_days   smallint[]  NOT NULL DEFAULT '{0}'
                            CHECK (closed_days <@ ARRAY[0,1,2,3,4,5,6]::smallint[]),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT clinic_hours_valid CHECK (close_time > open_time),
  CONSTRAINT clinic_has_open_day CHECK (cardinality(closed_days) < 7)
);
```

The clinic name is seeded from the deployment's `PUBLIC_CLINIC_NAME` (default
`Klinik Badag`), never hardcoded in application code.

### 4.2 Staff and sessions

```sql
CREATE TABLE staff (
  id            text PRIMARY KEY CHECK (id ~ '^[A-Z]{2,4}-[A-Z0-9]{3,8}$'),
  name          text        NOT NULL CHECK (char_length(btrim(name)) BETWEEN 3 AND 120),
  role          staff_role  NOT NULL,
  password_hash text        NOT NULL,
  shift         text        NOT NULL DEFAULT '—',
  active        boolean     NOT NULL DEFAULT true,
  last_login_at timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX staff_role_idx ON staff (role);
CREATE INDEX staff_active_idx ON staff (active);

CREATE TABLE staff_sessions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash   bytea       NOT NULL UNIQUE,
  staff_id     text        NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  user_agent   text,
  ip           inet,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  revoked_at   timestamptz,
  CONSTRAINT session_expiry_after_creation CHECK (expires_at > created_at)
);

CREATE INDEX staff_sessions_staff_idx ON staff_sessions (staff_id);
CREATE INDEX staff_sessions_expiry_idx ON staff_sessions (expires_at);
```

- Session token is random (32 bytes), stored only as SHA-256.
- `expires_at = last_seen_at + interval '30 minutes'`; the API slides it.
- A nightly/timer job deletes rows where `expires_at < now() - interval '7 days'`.

### 4.3 Patients

```sql
CREATE SEQUENCE patient_rm_seq START 1;

CREATE TABLE patients (
  rm             text PRIMARY KEY
                 DEFAULT ('RM-' || lpad(nextval('patient_rm_seq')::text, 4, '0')),
  name           text        NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 120),
  phone          text        NOT NULL CHECK (char_length(regexp_replace(phone, '\D', '', 'g')) BETWEEN 8 AND 15),
  phone_digits   text        GENERATED ALWAYS AS (regexp_replace(phone, '\D', '', 'g')) STORED,
  birth_place    text        NOT NULL DEFAULT '',
  birth_date     date        CHECK (birth_date IS NULL OR birth_date <= current_date),
  sex            sex_code,
  address        text        NOT NULL DEFAULT '',
  occupation     text        NOT NULL DEFAULT '',
  marital_status text        NOT NULL DEFAULT '',
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX patients_phone_digits_idx ON patients (phone_digits);
CREATE INDEX patients_name_idx ON patients (lower(name));
CREATE INDEX patients_birth_date_idx ON patients (birth_date);
```

- No. RM is generated by the sequence; the API never accepts a client-provided RM
  on create.
- Phone is stored as entered and compared by `phone_digits`.
- NIK lives on the booking (`patients` has no NIK in the current UI).

### 4.4 Queue counters

```sql
CREATE TABLE queue_counters (
  queue_date  date    NOT NULL,
  prefix      text    NOT NULL CHECK (prefix IN ('DV', 'ES')),
  last_number integer NOT NULL DEFAULT 0 CHECK (last_number >= 0),
  PRIMARY KEY (queue_date, prefix)
);
```

Used only through `next_queue_code()` below. Counters reset naturally by date.

### 4.5 Bookings

```sql
CREATE TABLE bookings (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id          smallint NOT NULL DEFAULT 1 REFERENCES clinic(id),
  code               text     NOT NULL,
  patient_rm         text     NOT NULL REFERENCES patients(rm) ON UPDATE CASCADE,
  visit_date         date     NOT NULL,
  slot_time          time     NOT NULL,
  seat_no            smallint NOT NULL CHECK (seat_no >= 1),
  category           visit_category NOT NULL,
  status             booking_status  NOT NULL DEFAULT 'Booked',
  online             boolean  NOT NULL DEFAULT true,
  name_snapshot      text     NOT NULL CHECK (char_length(btrim(name_snapshot)) BETWEEN 2 AND 120),
  phone_snapshot     text     NOT NULL,
  dob                date,
  nik                text     CHECK (nik IS NULL OR nik ~ '^\d{16}$'),
  concern            text     CHECK (concern IS NULL OR char_length(concern) <= 2000),
  gender             text,
  age                smallint CHECK (age IS NULL OR age BETWEEN 0 AND 130),
  fitzpatrick        fitzpatrick,
  allergies          text[]   NOT NULL DEFAULT '{}',
  created_by_staff_id text    REFERENCES staff(id),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  cancelled_at       timestamptz,
  CONSTRAINT booking_code_format CHECK (code ~ '^(DV|ES)-\d{3,}$'),
  CONSTRAINT booking_cancelled_consistency CHECK ((status = 'Cancelled') = (cancelled_at IS NOT NULL)),
  UNIQUE (visit_date, code),
  UNIQUE (visit_date, slot_time, seat_no)
);

CREATE INDEX bookings_date_time_idx ON bookings (visit_date, slot_time);
CREATE INDEX bookings_status_idx ON bookings (status);
CREATE INDEX bookings_patient_idx ON bookings (patient_rm);
CREATE INDEX bookings_code_idx ON bookings (code);
```

- `UNIQUE (visit_date, slot_time, seat_no)` is the hard guarantee against
  double-booking a seat; the capacity trigger assigns the seat.
- `code` uniqueness is per day, matching `DV-001` restarting each day.
- `name_snapshot`/`phone_snapshot` preserve what was entered even if the patient
  master is edited later. The UI displays the master name for existing patients;
  the API can join `patients` when `patient_rm` is present.

### 4.6 Booking history (read-only past visits)

The current UI shows a short "Riwayat Kunjungan" list per booking. Keep it as
snapshot rows; long-term clinical history comes from `medical_records`.

```sql
CREATE TABLE booking_history (
  id          bigserial PRIMARY KEY,
  booking_id  uuid    NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  visit_date  date    NOT NULL,
  diagnosis   text    NOT NULL,
  note        text    NOT NULL DEFAULT '',
  position    smallint NOT NULL DEFAULT 0
);

CREATE INDEX booking_history_booking_idx ON booking_history (booking_id, position);
```

### 4.7 Prescriptions

```sql
CREATE SEQUENCE prescription_display_seq START 1;

CREATE TABLE prescriptions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  display_id    text NOT NULL UNIQUE
                DEFAULT ('Rx-' || lpad(nextval('prescription_display_seq')::text, 2, '0')),
  booking_id    uuid NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE CASCADE,
  patient_name  text NOT NULL,
  doctor_name   text NOT NULL,
  type          rx_type NOT NULL,
  status        rx_status NOT NULL DEFAULT 'Pending',
  arrival       time NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Jakarta')::time),
  notes         text CHECK (notes IS NULL OR char_length(notes) <= 2000),
  batch_verified boolean NOT NULL DEFAULT false,
  created_by_staff_id text REFERENCES staff(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX prescriptions_status_idx ON prescriptions (status);
CREATE INDEX prescriptions_booking_idx ON prescriptions (booking_id);

CREATE TABLE prescription_items (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prescription_id uuid NOT NULL REFERENCES prescriptions(id) ON DELETE CASCADE,
  name           text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 160),
  route          drug_route NOT NULL,
  dosage         text NOT NULL DEFAULT '',
  application    text NOT NULL DEFAULT '',
  qty            integer NOT NULL CHECK (qty BETWEEN 1 AND 999),
  notes          text,
  position       smallint NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (prescription_id, name)
);

CREATE INDEX prescription_items_rx_idx ON prescription_items (prescription_id, position);

CREATE TABLE prescription_checks (
  prescription_id uuid NOT NULL,
  item_name       text NOT NULL,
  checked         boolean NOT NULL DEFAULT true,
  checked_by      text REFERENCES staff(id),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (prescription_id, item_name),
  FOREIGN KEY (prescription_id, item_name)
    REFERENCES prescription_items (prescription_id, name) ON DELETE CASCADE
);
```

- `booking_id` is `UNIQUE`: the current flow creates one prescription per completed
  consultation.
- The checklist uses item names because the UI keys checks by name; the composite
  foreign key keeps it referentially valid.

### 4.8 Invoices

```sql
CREATE TABLE invoice_counters (
  year        smallint PRIMARY KEY,
  last_number integer NOT NULL DEFAULT 0
);

CREATE TABLE invoices (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_no        text NOT NULL UNIQUE DEFAULT next_invoice_no(),
  booking_id        uuid NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE CASCADE,
  patient_name      text NOT NULL,
  stage             invoice_stage  NOT NULL DEFAULT 'Waiting Pharmacy',
  status            invoice_status NOT NULL DEFAULT 'Open',
  subtotal          integer NOT NULL CHECK (subtotal >= 0),
  total             integer CHECK (total IS NULL OR total >= 0),
  discount_applied  boolean NOT NULL DEFAULT false,
  method            payment_method,
  tendered          integer CHECK (tendered IS NULL OR tendered >= 0),
  paid_by_staff_id  text REFERENCES staff(id),
  paid_at           timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT invoice_paid_consistency CHECK (
    (status = 'Paid')
    = (paid_at IS NOT NULL AND method IS NOT NULL AND total IS NOT NULL)
  ),
  CONSTRAINT invoice_cash_tendered CHECK (
    method IS DISTINCT FROM 'Cash (Tunai)' OR (tendered IS NOT NULL AND total IS NOT NULL AND tendered >= total)
  )
);

CREATE INDEX invoices_status_idx ON invoices (status, stage);
CREATE INDEX invoices_booking_idx ON invoices (booking_id);

CREATE TABLE invoice_items (
  id         bigserial PRIMARY KEY,
  invoice_id uuid NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  label      text NOT NULL,
  qty        integer NOT NULL CHECK (qty > 0),
  unit       integer NOT NULL CHECK (unit >= 0),
  position   smallint NOT NULL DEFAULT 0
);

CREATE INDEX invoice_items_invoice_idx ON invoice_items (invoice_id, position);
```

`subtotal` is stored to keep historical receipts stable even if catalog prices
change. `total` is written at payment time (subtotal × 0.9 when discounted).

### 4.9 Medical records

```sql
CREATE TABLE medical_records (
  booking_id uuid PRIMARY KEY REFERENCES bookings(id) ON DELETE CASCADE,

  -- B. Anamnesis
  chief_complaint   text NOT NULL DEFAULT '',
  present_illness   text NOT NULL DEFAULT '',
  past_history      text NOT NULL DEFAULT '',
  family_history    text NOT NULL DEFAULT '',
  allergies         text NOT NULL DEFAULT '',
  current_meds      text NOT NULL DEFAULT '',

  -- C. General physical exam
  general_condition general_condition,
  consciousness     consciousness,
  consciousness_note text NOT NULL DEFAULT '',
  blood_pressure    text NOT NULL DEFAULT '',
  pulse             text NOT NULL DEFAULT '',
  temperature       text NOT NULL DEFAULT '',
  respiratory_rate  text NOT NULL DEFAULT '',
  weight            text NOT NULL DEFAULT '',
  height            text NOT NULL DEFAULT '',
  general_notes     text NOT NULL DEFAULT '',

  -- D. Dermatology
  lesion_location      text NOT NULL DEFAULT '',
  lesion_distribution  text NOT NULL DEFAULT '',
  lesion_morphology    text NOT NULL DEFAULT '',
  lesion_character     text NOT NULL DEFAULT '',
  skin_description     text NOT NULL DEFAULT '',
  adnexa               text[] NOT NULL DEFAULT '{}',
  derm_support         text[] NOT NULL DEFAULT '{}',
  body_map             text[] NOT NULL DEFAULT '{}',

  -- E. Venereology
  veneral_history   text NOT NULL DEFAULT '',
  veneral_symptoms  text[] NOT NULL DEFAULT '{}',
  genital_exam      text NOT NULL DEFAULT '',
  veneral_support   text[] NOT NULL DEFAULT '{}',
  veneral_result    text NOT NULL DEFAULT '',

  -- F. Aesthetics
  aesthetic_goals      text NOT NULL DEFAULT '',
  skin_type            skin_type,
  aesthetic_findings   text[] NOT NULL DEFAULT '{}',
  fitzpatrick          fitzpatrick,
  aesthetic_score      text NOT NULL DEFAULT '',
  aesthetic_history    text NOT NULL DEFAULT '',
  clinical_photo       clinical_photo,
  aesthetic_assessment text NOT NULL DEFAULT '',
  aesthetic_plan       text NOT NULL DEFAULT '',

  -- G. Diagnosis
  primary_diagnosis   text NOT NULL DEFAULT '',
  secondary_diagnosis text NOT NULL DEFAULT '',
  icd10               text NOT NULL DEFAULT '',
  diagnosis_type      diagnosis_type,

  -- H. Supporting exams
  support_exam_results text NOT NULL DEFAULT '',

  -- I. Therapy
  therapy   text NOT NULL DEFAULT '',
  education text NOT NULL DEFAULT '',

  -- J. Follow-up and sign-off
  follow_up_date date,
  follow_up_plan text NOT NULL DEFAULT '',

  created_by_staff_id text REFERENCES staff(id),
  updated_by_staff_id text REFERENCES staff(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX medical_records_updated_idx ON medical_records (updated_at);
```

The record is a full replace on save (the UI edits a draft and submits once); the
API uses `updated_at` for optimistic concurrency.

### 4.10 Active queue calls

```sql
CREATE TABLE active_calls (
  id           bigserial PRIMARY KEY,
  clinic_id    smallint NOT NULL DEFAULT 1 REFERENCES clinic(id),
  booking_id   uuid NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  patient_name text NOT NULL,
  destination  call_destination NOT NULL,
  called_at    timestamptz NOT NULL DEFAULT now(),
  call_label   time NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Jakarta')::time),
  called_by    text NOT NULL REFERENCES staff(id),
  ended_at     timestamptz
);

CREATE INDEX active_calls_open_idx ON active_calls (called_at DESC);
CREATE UNIQUE INDEX active_calls_one_open_per_clinic
  ON active_calls (clinic_id)
  WHERE ended_at IS NULL;
```

The partial unique index is the database guarantee that only one call is active.
Publishing a call runs in one transaction: set `ended_at = now()` on the open row,
insert the new row.

### 4.11 Audit events

```sql
CREATE TABLE audit_events (
  id              bigserial PRIMARY KEY,
  occurred_at     timestamptz NOT NULL DEFAULT now(),
  actor_staff_id  text REFERENCES staff(id),
  action          text NOT NULL,
  entity          text NOT NULL,
  entity_id       text,
  ip              inet,
  metadata        jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX audit_events_actor_idx ON audit_events (actor_staff_id, occurred_at DESC);
CREATE INDEX audit_events_entity_idx ON audit_events (entity, entity_id, occurred_at DESC);
CREATE INDEX audit_events_occurred_idx ON audit_events (occurred_at);
```

Do not store passwords, session tokens, NIK, or clinical free text in `metadata`.

---

## 5. Functions and triggers

### 5.1 Updated-at trigger

```sql
CREATE OR REPLACE FUNCTION touch_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

CREATE TRIGGER clinic_touch BEFORE UPDATE ON clinic
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER staff_touch BEFORE UPDATE ON staff
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER patients_touch BEFORE UPDATE ON patients
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER bookings_touch BEFORE UPDATE ON bookings
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER prescriptions_touch BEFORE UPDATE ON prescriptions
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER invoices_touch BEFORE UPDATE ON invoices
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER medical_records_touch BEFORE UPDATE ON medical_records
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
```

### 5.2 Queue code generator

```sql
CREATE OR REPLACE FUNCTION next_queue_code(p_date date, p_category visit_category)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v_prefix text := CASE WHEN p_category = 'Estetika' THEN 'ES' ELSE 'DV' END;
  v_number integer;
BEGIN
  INSERT INTO queue_counters (queue_date, prefix, last_number)
  VALUES (p_date, v_prefix, 1)
  ON CONFLICT (queue_date, prefix)
  DO UPDATE SET last_number = queue_counters.last_number + 1
  RETURNING last_number INTO v_number;

  RETURN v_prefix || '-' || lpad(v_number::text, 3, '0');
END $$;
```

Call it inside the booking transaction and assign the result to `bookings.code`.
The upsert takes a row lock, so concurrent bookings cannot receive the same code.

### 5.3 Seat assignment and capacity

```sql
CREATE OR REPLACE FUNCTION assign_booking_seat()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_capacity smallint;
  v_taken    integer;
BEGIN
  -- Serialize bookings for the same slot.
  PERFORM pg_advisory_xact_lock(
    hashtextextended(NEW.visit_date::text || ' ' || NEW.slot_time::text, 0)
  );

  SELECT slot_capacity INTO v_capacity FROM clinic WHERE id = NEW.clinic_id;

  SELECT count(*) INTO v_taken
  FROM bookings
  WHERE visit_date = NEW.visit_date
    AND slot_time = NEW.slot_time
    AND status <> 'Cancelled';

  IF v_taken >= v_capacity THEN
    RAISE EXCEPTION 'slot_full' USING ERRCODE = 'P0001';
  END IF;

  NEW.seat_no := v_taken + 1;
  RETURN NEW;
END $$;

CREATE TRIGGER bookings_assign_seat
  BEFORE INSERT ON bookings
  FOR EACH ROW EXECUTE FUNCTION assign_booking_seat();
```

- Cancelled bookings free the seat and are excluded from the count.
- Reopening a cancelled booking is not supported; create a new booking instead.
- The unique index on `(visit_date, slot_time, seat_no)` remains as a second guard.
- If capacity decreases while a slot is over capacity, existing bookings stay valid;
  new inserts are rejected.

### 5.4 Invoice number generator

```sql
CREATE OR REPLACE FUNCTION next_invoice_no()
RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v_year   smallint := EXTRACT(YEAR FROM (now() AT TIME ZONE 'Asia/Jakarta'))::smallint;
  v_number integer;
BEGIN
  INSERT INTO invoice_counters (year, last_number)
  VALUES (v_year, 1)
  ON CONFLICT (year)
  DO UPDATE SET last_number = invoice_counters.last_number + 1
  RETURNING last_number INTO v_number;

  RETURN 'INV-' || v_year::text || '-' || lpad(v_number::text, 4, '0');
END $$;
```

### 5.5 Status transitions

Enums constrain values; transitions are enforced by the API inside a transaction
(`UPDATE ... WHERE id = $1 AND status = $expected RETURNING *`, then `409` if no row
was returned). This avoids duplicating transition tables in triggers while still
being race-safe.

Allowed transitions:

```text
booking:      Booked → Checked-In → In Room → Completed
              Booked | Checked-In → Cancelled
prescription: Pending → Compounding → Ready for Pickup
invoice:      Open → Paid
call:         open (ended_at IS NULL) → ended (ended_at set), then a new open call
```

### 5.6 Business-rule helpers

```sql
-- Seat availability for one slot (used by GET /availability).
CREATE OR REPLACE FUNCTION seats_left(p_date date, p_time time)
RETURNS integer LANGUAGE sql STABLE AS $$
  SELECT GREATEST(
    0,
    (SELECT slot_capacity FROM clinic WHERE id = 1)
    - (SELECT count(*) FROM bookings
       WHERE visit_date = p_date
         AND slot_time = p_time
         AND status <> 'Cancelled')
  );
$$;

-- Effective invoice totals are computed at payment time in the API:
-- subtotal = SUM(qty * unit); total = discount ? round(subtotal * 0.9) : subtotal.
```

---

## 6. Indexes and performance

| Query | Index |
| --- | --- |
| Availability for a date | `bookings_date_time_idx`, `seats_left()` |
| Register queue by status | `bookings_status_idx` |
| Patient lookup by phone | `patients_phone_digits_idx` |
| Patient search by name | `patients_name_idx` (prefix); add `pg_trgm` GIN if fuzzy search is needed |
| Prescription queue | `prescriptions_status_idx` |
| Cashier list | `invoices_status_idx (status, stage)` |
| Display current call | `active_calls_one_open_per_clinic` |
| Audit investigation | `audit_events_entity_idx`, `audit_events_actor_idx` |

Expected volume is small (tens to hundreds of bookings per day). No partitioning is
needed initially. Add `pg_trgm` only if patient search becomes slow.

---

## 7. Common queries

### Availability for a date

```sql
SELECT
  t.slot_time,
  seats_left($1::date, t.slot_time) AS seats_left,
  (SELECT count(*) FROM bookings b
    WHERE b.visit_date = $1::date
      AND b.slot_time = t.slot_time
      AND b.status <> 'Cancelled') AS taken
FROM generate_series(
  (SELECT open_time FROM clinic WHERE id = 1),
  (SELECT close_time FROM clinic WHERE id = 1) - (SELECT slot_minutes * interval '1 minute' FROM clinic WHERE id = 1),
  (SELECT slot_minutes * interval '1 minute' FROM clinic WHERE id = 1)
) AS t(slot_time);
```

The API filters out slots that are in the past for today and applies closed days
before returning the list.

### Booking with patient linkage and queue code (transaction outline)

```sql
BEGIN;

-- 1. Resolve or create the patient.
--    INSERT ... RETURNING rm, or SELECT by normalized phone.
-- 2. Generate the code and insert the booking; the trigger assigns the seat.
INSERT INTO bookings (
  code, patient_rm, visit_date, slot_time, category, online,
  name_snapshot, phone_snapshot, dob, nik, concern, created_by_staff_id
) VALUES (
  next_queue_code($1::date, $2::visit_category),
  $3, $1::date, $4::time, $2::visit_category, $5,
  $6, $7, $8, $9, $10, $11
)
RETURNING *;

COMMIT;
```

### Current call for the display

```sql
SELECT
  b.code,
  b.visit_date,
  b.slot_time,
  c.destination,
  c.called_at,
  c.call_label
FROM active_calls c
JOIN bookings b ON b.id = c.booking_id
WHERE c.ended_at IS NULL
ORDER BY c.called_at DESC
LIMIT 1;
```

Masking (`S**** W********`) happens in the API mapping layer, not in SQL, so the
raw name never leaves the server.

### Payment (transaction outline)

```sql
BEGIN;

SELECT * FROM invoices WHERE id = $1 FOR UPDATE;

-- API verifies status = 'Open', method, and cash tendered >= computed total.
UPDATE invoices
SET status = 'Paid',
    method = $2,
    tendered = $3,
    total = $4,
    discount_applied = $5,
    paid_by_staff_id = $6,
    paid_at = now()
WHERE id = $1 AND status = 'Open'
RETURNING *;

COMMIT;
```

---

## 8. Mapping from the prototype

| Prototype (`localStorage`) | Tables |
| --- | --- |
| `dv_clinic:patients` | `patients` |
| `dv_clinic:bookings` (+ `history`) | `bookings`, `booking_history` |
| `dv_clinic:prescriptions` (+ `items`, `checked`) | `prescriptions`, `prescription_items`, `prescription_checks` |
| `dv_clinic:invoices` | `invoices`, `invoice_items` |
| `dv_clinic:medical-records` | `medical_records` |
| `dv_clinic:staff` | `staff` (password hashed on import) |
| `dv_clinic:session` | `staff_sessions` (new sessions; do not import tokens) |
| `dv_clinic:settings` | `clinic` (single row) |
| `dv_clinic:active-call` | `active_calls` |
| `dv_clinic:rx-drafts` | Not persisted; drafts stay client-side |
| `dv_clinic:call-lang/voice/rate` | Not persisted; device-local preferences |
| `dv_clinic:slots` | Derived from `clinic` + `bookings`; no table |
| `dv_clinic:queue counters` (implicit) | `queue_counters` |

Frontend type → table columns:

| Type | Source |
| --- | --- |
| `Patient` | `patients` (camelCase mapping) |
| `Booking` | `bookings` + `patients` + `booking_history` |
| `Prescription` | `prescriptions` + nested `prescription_items` + `prescription_checks` |
| `Invoice` | `invoices` + nested `invoice_items` |
| `MedicalRecord` | `medical_records` |
| `StaffMember` | `staff` (never expose `password_hash`) |
| `ClinicSettings` | `clinic` |
| `ActiveCall` | `active_calls` (masked name in API) |

---

## 9. Seed data

Seed in this order, inside one transaction:

1. `clinic` — name from `PUBLIC_CLINIC_NAME`, address, WhatsApp, hours 09:00–21:00,
   30-minute slots, capacity 4, closed day Sunday.
2. `staff` — the five demo accounts with Argon2id hashes:
   `RG-0021` (register), `NK-0142` (dokter), `AP-0033` (apoteker), `KS-0008` (kasir),
   `SA-0001` (superadmin); password `aura2026` (demo only).
3. `patients` — six demo patients, No. RM `RM-0001`–`RM-0006`; then set
   `patient_rm_seq` to at least 7.
4. `bookings` — the eight demo bookings; recompute codes/counters so
   `queue_counters` matches `DV-001`, `DV-002`, `ES-003`, etc.
   Seat numbers are assigned 1..n per slot.
5. `booking_history` — the past-visit rows shown on the doctor page.
6. `prescriptions` + items + checks — the three demo prescriptions.
7. `invoices` + items — the three demo invoices; set `invoice_counters` to the
   highest imported number for the current year.
8. `medical_records` — empty for staging; the UI creates records on demand.

Do not seed `staff_sessions`, `audit_events`, or `active_calls` in production.

---

## 10. Migration and retention

- Migrations run before the app starts, in a transaction when possible.
- Never edit an applied migration; add a new one.
- Backups: daily full backup + WAL archiving if available; retention decided with the
  clinic (suggest 30 daily, 12 monthly).
- `staff_sessions` cleanup: delete rows expired more than 7 days ago.
- `active_calls`: keep history for 30 days, then delete ended rows (or archive).
- `audit_events`: retain at least 2 years for clinical/financial traceability.
- Patient and medical data are never deleted through the UI; a future retention
  policy must be approved by the clinic.

---

## 11. Schema decisions to confirm

1. One prescription and one invoice per booking (`UNIQUE`) — matches today's flow.
   Remove the unique constraints if partial/multiple billing is expected.
2. Slot capacity is a clinic setting (4 now); a capacity change does not rewrite
   existing bookings.
3. Queue codes reset daily per prefix and are never reused after cancellation.
4. Medical record free-text fields are plain text; no rich text or markdown.
5. NIK is stored on the booking, not the patient master (matches the UI).
6. Allergies are stored twice: `bookings.allergies` as the intake snapshot and
   `medical_records.allergies` as the clinical note. Keep both.
7. The display schema stores the full patient name for internal audit; the API must
   mask it on every display response.
