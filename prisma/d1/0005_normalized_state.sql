-- Skema tabel ternormalisasi DERMA VE (pengganti dokumen ClinicState.json).
-- Dibuat oleh scripts/migrate-json-to-tables.mjs; aman dijalankan ulang untuk tabel baru.
-- Catatan: tabel Staff lama (kosong) diganti oleh skrip migrasi sebelum DDL ini dijalankan.

CREATE TABLE IF NOT EXISTS "Staff" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "username" TEXT,
  "uuid" TEXT,
  "name" TEXT,
  "role" TEXT,
  "passwordHash" TEXT,
  "active" INTEGER,
  "mustChangePassword" INTEGER,
  "avatarUrl" TEXT,
  "createdAt" TEXT,
  "updatedAt" TEXT,
  "extra" TEXT
);
CREATE TABLE IF NOT EXISTS "Services" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "name" TEXT,
  "category" TEXT,
  "price" INTEGER,
  "note" TEXT,
  "handled_by" TEXT,
  "active" INTEGER,
  "deleted_at" TEXT,
  "deleted_by" TEXT,
  "deleted_reason" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "extra" TEXT
);
CREATE TABLE IF NOT EXISTS "Patients" (
  "rm" TEXT NOT NULL PRIMARY KEY,
  "person_id" TEXT,
  "name" TEXT,
  "birth_place" TEXT,
  "birth_date" TEXT,
  "sex" TEXT,
  "phone" TEXT,
  "nik" TEXT,
  "address" TEXT,
  "occupation" TEXT,
  "marital_status" TEXT,
  "member_no" TEXT,
  "deleted_at" TEXT,
  "deleted_by" TEXT,
  "deleted_reason" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "extra" TEXT
);
CREATE TABLE IF NOT EXISTS "Bookings" (
  "code" TEXT NOT NULL PRIMARY KEY,
  "public_id" TEXT,
  "rm" TEXT,
  "member_no" TEXT,
  "therapist_id" TEXT,
  "therapist_name" TEXT,
  "therapist_started_at" TEXT,
  "therapist_completed_at" TEXT,
  "name" TEXT,
  "phone" TEXT,
  "category" TEXT,
  "time" TEXT,
  "status" TEXT,
  "day" TEXT,
  "date" TEXT,
  "online" INTEGER,
  "created_at" TEXT,
  "created_by" TEXT,
  "verified_at" TEXT,
  "verified_by" TEXT,
  "dob" TEXT,
  "nik" TEXT,
  "gender" TEXT,
  "age" INTEGER,
  "fitzpatrick" TEXT,
  "allergies" TEXT,
  "concern" TEXT,
  "history" TEXT,
  "profile_incomplete" INTEGER,
  "consultation_done" INTEGER,
  "needs_prescription" INTEGER,
  "prescription_verified" INTEGER,
  "service_id" TEXT,
  "service_name" TEXT,
  "handled_by" TEXT,
  "reschedule_count" INTEGER,
  "rescheduled_at" TEXT,
  "prescription" TEXT,
  "extra" TEXT
);
CREATE TABLE IF NOT EXISTS "Prescriptions" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "code" TEXT,
  "patient" TEXT,
  "doctor" TEXT,
  "status" TEXT,
  "type" TEXT,
  "arrival" TEXT,
  "notes" TEXT,
  "batch_verified" INTEGER,
  "expiry_date" TEXT,
  "checked" TEXT,
  "called_at" TEXT,
  "items" TEXT,
  "extra" TEXT
);
CREATE TABLE IF NOT EXISTS "Invoices" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "invoice_no" TEXT,
  "code" TEXT,
  "patient" TEXT,
  "items" TEXT,
  "stage" TEXT,
  "status" TEXT,
  "method" TEXT,
  "tendered" INTEGER,
  "total" INTEGER,
  "discount_applied" INTEGER,
  "discount_percent" REAL,
  "discount_type" TEXT,
  "discount_value" INTEGER,
  "discount_amount" INTEGER,
  "paid_at" TEXT,
  "transaction_id" TEXT,
  "cashier" TEXT,
  "therapist_id" TEXT,
  "therapist_name" TEXT,
  "edc_reference" TEXT,
  "payment_reference" TEXT,
  "extra" TEXT
);
CREATE TABLE IF NOT EXISTS "Stock" (
  "name" TEXT NOT NULL PRIMARY KEY,
  "code" TEXT,
  "count" INTEGER,
  "unit" TEXT,
  "deleted_at" TEXT,
  "deleted_by" TEXT,
  "deleted_reason" TEXT,
  "extra" TEXT
);
CREATE TABLE IF NOT EXISTS "StockMovements" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "medicine_id" TEXT,
  "medicine_name" TEXT,
  "date" TEXT,
  "reference_id" TEXT,
  "patient_id" TEXT,
  "patient_name" TEXT,
  "in_qty" INTEGER,
  "out_qty" INTEGER,
  "remaining_stock" INTEGER,
  "batch_no" TEXT,
  "staff_id" TEXT,
  "staff_name" TEXT,
  "note" TEXT,
  "extra" TEXT
);
CREATE TABLE IF NOT EXISTS "Catalog" (
  "name" TEXT NOT NULL PRIMARY KEY,
  "code" TEXT,
  "route" TEXT,
  "dosage" TEXT,
  "application" TEXT,
  "price" INTEGER,
  "deleted_at" TEXT,
  "deleted_by" TEXT,
  "extra" TEXT
);
CREATE TABLE IF NOT EXISTS "Soap" (
  "booking_code" TEXT NOT NULL PRIMARY KEY,
  "s" TEXT,
  "o" TEXT,
  "a" TEXT,
  "p" TEXT
);
CREATE TABLE IF NOT EXISTS "RxDrafts" (
  "booking_code" TEXT NOT NULL PRIMARY KEY,
  "items" TEXT
);
CREATE TABLE IF NOT EXISTS "MedicalRecords" (
  "booking_code" TEXT NOT NULL PRIMARY KEY,
  "data" TEXT
);
CREATE TABLE IF NOT EXISTS "PracticeSlots" (
  "date" TEXT NOT NULL,
  "time" TEXT NOT NULL,
  "state" TEXT NOT NULL DEFAULT 'available',
  PRIMARY KEY ("date", "time")
);
CREATE TABLE IF NOT EXISTS "Settings" (
  "key" TEXT NOT NULL PRIMARY KEY,
  "value" TEXT NOT NULL,
  "updated_at" TEXT
);
CREATE TABLE IF NOT EXISTS "ClinicMeta" (
  "key" TEXT NOT NULL PRIMARY KEY,
  "value" TEXT,
  "updated_at" TEXT
);
CREATE INDEX IF NOT EXISTS "Services_active_idx" ON "Services" ("active");
CREATE INDEX IF NOT EXISTS "Patients_phone_idx" ON "Patients" ("phone");
CREATE INDEX IF NOT EXISTS "Patients_nik_idx" ON "Patients" ("nik");
CREATE INDEX IF NOT EXISTS "Bookings_date_time_idx" ON "Bookings" ("date", "time");
CREATE INDEX IF NOT EXISTS "Invoices_status_idx" ON "Invoices" ("status");
