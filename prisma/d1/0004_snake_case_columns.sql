-- Selaraskan nama kolom soft delete, handled_by, EDC, dan stock_movements
-- dengan konvensi snake_case pada prompt revisi.

ALTER TABLE "Patient" RENAME COLUMN "deletedAt" TO "deleted_at";
ALTER TABLE "Patient" RENAME COLUMN "deletedBy" TO "deleted_by";

ALTER TABLE "Drug" RENAME COLUMN "deletedAt" TO "deleted_at";
ALTER TABLE "Drug" RENAME COLUMN "deletedBy" TO "deleted_by";

ALTER TABLE "Service" RENAME COLUMN "handledBy" TO "handled_by";
ALTER TABLE "Service" RENAME COLUMN "deletedAt" TO "deleted_at";
ALTER TABLE "Service" RENAME COLUMN "deletedBy" TO "deleted_by";

ALTER TABLE "Invoice" RENAME COLUMN "edcReference" TO "edc_reference";

ALTER TABLE "stock_movements" RENAME COLUMN "medicineId" TO "medicine_id";
ALTER TABLE "stock_movements" RENAME COLUMN "medicineName" TO "medicine_name";
ALTER TABLE "stock_movements" RENAME COLUMN "referenceId" TO "reference_id";
ALTER TABLE "stock_movements" RENAME COLUMN "patientId" TO "patient_id";
ALTER TABLE "stock_movements" RENAME COLUMN "patientName" TO "patient_name";
ALTER TABLE "stock_movements" RENAME COLUMN "inQty" TO "in_qty";
ALTER TABLE "stock_movements" RENAME COLUMN "outQty" TO "out_qty";
ALTER TABLE "stock_movements" RENAME COLUMN "remainingStock" TO "remaining_stock";
ALTER TABLE "stock_movements" RENAME COLUMN "batchNo" TO "batch_no";
ALTER TABLE "stock_movements" RENAME COLUMN "staffId" TO "staff_id";
ALTER TABLE "stock_movements" RENAME COLUMN "staffName" TO "staff_name";
