-- Soft delete pasien/obat/layanan, username staf, penanganan layanan,
-- referensi EDC, dan mutasi stok untuk Kartu Stok.

ALTER TABLE "Patient" ADD COLUMN "deletedAt" DATETIME;
ALTER TABLE "Patient" ADD COLUMN "deletedBy" TEXT;

ALTER TABLE "Drug" ADD COLUMN "deletedAt" DATETIME;
ALTER TABLE "Drug" ADD COLUMN "deletedBy" TEXT;

ALTER TABLE "Service" ADD COLUMN "handledBy" TEXT NOT NULL DEFAULT 'doctor';
ALTER TABLE "Service" ADD COLUMN "deletedAt" DATETIME;
ALTER TABLE "Service" ADD COLUMN "deletedBy" TEXT;

ALTER TABLE "Staff" ADD COLUMN "username" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "Staff_username_key" ON "Staff" ("username");

ALTER TABLE "Invoice" ADD COLUMN "edcReference" TEXT;

CREATE TABLE IF NOT EXISTS "stock_movements" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "medicineId" TEXT NOT NULL,
  "medicineName" TEXT NOT NULL,
  "date" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "referenceId" TEXT,
  "patientId" TEXT,
  "patientName" TEXT,
  "inQty" INTEGER NOT NULL DEFAULT 0,
  "outQty" INTEGER NOT NULL DEFAULT 0,
  "remainingStock" INTEGER,
  "batchNo" TEXT,
  "staffId" TEXT,
  "staffName" TEXT,
  "note" TEXT
);

CREATE INDEX IF NOT EXISTS "stock_movements_medicineName_date_idx"
  ON "stock_movements" ("medicineName", "date");
