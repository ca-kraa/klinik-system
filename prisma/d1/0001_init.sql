-- CreateTable
CREATE TABLE "ClinicSettings" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT DEFAULT 1,
    "openTime" TEXT NOT NULL DEFAULT '09:00',
    "closeTime" TEXT NOT NULL DEFAULT '21:00',
    "slotMinutes" INTEGER NOT NULL DEFAULT 30,
    "closedDays" TEXT NOT NULL DEFAULT '[0]',
    "displayCode" TEXT NOT NULL DEFAULT '123456',
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "Staff" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "StaffSession" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "staffId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" DATETIME NOT NULL,
    "revokedAt" DATETIME,
    CONSTRAINT "StaffSession_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Patient" (
    "rm" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "birthPlace" TEXT NOT NULL DEFAULT '',
    "birthDate" TEXT,
    "sex" TEXT,
    "phone" TEXT NOT NULL,
    "nik" TEXT,
    "address" TEXT NOT NULL DEFAULT '',
    "occupation" TEXT NOT NULL DEFAULT '',
    "maritalStatus" TEXT NOT NULL DEFAULT '',
    "memberNo" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "PastVisit" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "patientRm" TEXT NOT NULL,
    "visitedOn" TEXT NOT NULL,
    "diagnosis" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "bookingCode" TEXT,
    CONSTRAINT "PastVisit_patientRm_fkey" FOREIGN KEY ("patientRm") REFERENCES "Patient" ("rm") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Booking" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code" TEXT NOT NULL,
    "patientRm" TEXT,
    "doctorId" TEXT,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "category" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "time" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Booked',
    "online" BOOLEAN NOT NULL DEFAULT false,
    "concern" TEXT,
    "allergies" TEXT NOT NULL DEFAULT '[]',
    "fitzpatrick" TEXT,
    "dob" TEXT,
    "nik" TEXT,
    "gender" TEXT,
    "age" INTEGER,
    "profileIncomplete" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Booking_patientRm_fkey" FOREIGN KEY ("patientRm") REFERENCES "Patient" ("rm") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Booking_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "Staff" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PracticeSlot" (
    "date" TEXT NOT NULL,
    "time" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'available',
    "capacity" INTEGER NOT NULL DEFAULT 4,
    "updatedAt" DATETIME NOT NULL,

    PRIMARY KEY ("date", "time")
);

-- CreateTable
CREATE TABLE "Drug" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "code" TEXT,
    "name" TEXT NOT NULL,
    "route" TEXT NOT NULL,
    "dosage" TEXT NOT NULL DEFAULT '',
    "application" TEXT NOT NULL DEFAULT '',
    "price" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "StockItem" (
    "drugId" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "count" INTEGER,
    "unit" TEXT NOT NULL DEFAULT 'unit',
    "threshold" INTEGER NOT NULL DEFAULT 20,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "StockItem_drugId_fkey" FOREIGN KEY ("drugId") REFERENCES "Drug" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "StockMovement" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "drugId" INTEGER NOT NULL,
    "delta" INTEGER NOT NULL,
    "countAfter" INTEGER NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "staffId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StockMovement_drugId_fkey" FOREIGN KEY ("drugId") REFERENCES "Drug" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "StockMovement_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Prescription" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "bookingCode" TEXT NOT NULL,
    "patientRm" TEXT,
    "doctorId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'Pending',
    "type" TEXT NOT NULL,
    "arrival" TEXT NOT NULL DEFAULT '00:00',
    "notes" TEXT,
    "batchVerified" BOOLEAN NOT NULL DEFAULT false,
    "expiryDate" TEXT,
    "checkedItems" TEXT NOT NULL DEFAULT '[]',
    "calledAt" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Prescription_patientRm_fkey" FOREIGN KEY ("patientRm") REFERENCES "Patient" ("rm") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Prescription_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "Staff" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PrescriptionItem" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "prescriptionId" TEXT NOT NULL,
    "drugId" INTEGER,
    "name" TEXT NOT NULL,
    "route" TEXT NOT NULL,
    "dosage" TEXT NOT NULL DEFAULT '',
    "application" TEXT NOT NULL DEFAULT '',
    "qty" INTEGER NOT NULL,
    "notes" TEXT,
    CONSTRAINT "PrescriptionItem_prescriptionId_fkey" FOREIGN KEY ("prescriptionId") REFERENCES "Prescription" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PrescriptionItem_drugId_fkey" FOREIGN KEY ("drugId") REFERENCES "Drug" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MedicalRecord" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "bookingCode" TEXT NOT NULL,
    "patientRm" TEXT,
    "doctorId" TEXT,
    "soapSubjective" TEXT NOT NULL DEFAULT '',
    "soapObjective" TEXT NOT NULL DEFAULT '',
    "soapAssessment" TEXT NOT NULL DEFAULT '',
    "soapPlan" TEXT NOT NULL DEFAULT '',
    "chiefComplaint" TEXT NOT NULL DEFAULT '',
    "presentIllness" TEXT NOT NULL DEFAULT '',
    "pastHistory" TEXT NOT NULL DEFAULT '',
    "familyHistory" TEXT NOT NULL DEFAULT '',
    "allergies" TEXT NOT NULL DEFAULT '',
    "currentMeds" TEXT NOT NULL DEFAULT '',
    "currentMedications" TEXT NOT NULL DEFAULT '[]',
    "generalCondition" TEXT NOT NULL DEFAULT '',
    "consciousness" TEXT NOT NULL DEFAULT '',
    "consciousnessNote" TEXT NOT NULL DEFAULT '',
    "bloodPressure" TEXT NOT NULL DEFAULT '',
    "pulse" TEXT NOT NULL DEFAULT '',
    "temperature" TEXT NOT NULL DEFAULT '',
    "respiratoryRate" TEXT NOT NULL DEFAULT '',
    "weight" TEXT NOT NULL DEFAULT '',
    "height" TEXT NOT NULL DEFAULT '',
    "generalNotes" TEXT NOT NULL DEFAULT '',
    "lesionLocation" TEXT NOT NULL DEFAULT '',
    "lesionDistribution" TEXT NOT NULL DEFAULT '',
    "lesionMorphology" TEXT NOT NULL DEFAULT '',
    "lesionCharacter" TEXT NOT NULL DEFAULT '',
    "skinDescription" TEXT NOT NULL DEFAULT '',
    "adnexa" TEXT NOT NULL DEFAULT '[]',
    "dermSupport" TEXT NOT NULL DEFAULT '[]',
    "bodyMap" TEXT NOT NULL DEFAULT '[]',
    "venerealHistory" TEXT NOT NULL DEFAULT '',
    "venerealSymptoms" TEXT NOT NULL DEFAULT '[]',
    "genitalExam" TEXT NOT NULL DEFAULT '',
    "venerealSupport" TEXT NOT NULL DEFAULT '[]',
    "venerealResult" TEXT NOT NULL DEFAULT '',
    "aestheticGoals" TEXT NOT NULL DEFAULT '',
    "skinType" TEXT NOT NULL DEFAULT '',
    "aestheticFindings" TEXT NOT NULL DEFAULT '[]',
    "fitzpatrick" TEXT NOT NULL DEFAULT '',
    "aestheticScore" TEXT NOT NULL DEFAULT '',
    "aestheticHistory" TEXT NOT NULL DEFAULT '',
    "clinicalPhotoFlag" TEXT NOT NULL DEFAULT '',
    "aestheticAssessment" TEXT NOT NULL DEFAULT '',
    "aestheticPlan" TEXT NOT NULL DEFAULT '',
    "primaryDiagnosis" TEXT NOT NULL DEFAULT '',
    "secondaryDiagnosis" TEXT NOT NULL DEFAULT '',
    "icd10" TEXT NOT NULL DEFAULT '',
    "diagnosisType" TEXT NOT NULL DEFAULT '',
    "supportExamResults" TEXT NOT NULL DEFAULT '',
    "therapy" TEXT NOT NULL DEFAULT '',
    "education" TEXT NOT NULL DEFAULT '',
    "followUpDate" TEXT,
    "followUpPlan" TEXT NOT NULL DEFAULT '',
    "signature" TEXT,
    "signedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "MedicalRecord_patientRm_fkey" FOREIGN KEY ("patientRm") REFERENCES "Patient" ("rm") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "MedicalRecord_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "Staff" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "TherapyItem" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "medicalRecordId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "qty" INTEGER NOT NULL DEFAULT 1,
    "instruction" TEXT NOT NULL DEFAULT '',
    CONSTRAINT "TherapyItem_medicalRecordId_fkey" FOREIGN KEY ("medicalRecordId") REFERENCES "MedicalRecord" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MedicalRecordPhoto" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "medicalRecordId" TEXT NOT NULL,
    "storagePath" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MedicalRecordPhoto_medicalRecordId_fkey" FOREIGN KEY ("medicalRecordId") REFERENCES "MedicalRecord" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Invoice" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "invoiceNo" TEXT NOT NULL,
    "bookingCode" TEXT NOT NULL,
    "patientRm" TEXT,
    "stage" TEXT NOT NULL DEFAULT 'Waiting Pharmacy',
    "status" TEXT NOT NULL DEFAULT 'Open',
    "discountPercent" REAL NOT NULL DEFAULT 0,
    "total" INTEGER NOT NULL DEFAULT 0,
    "method" TEXT,
    "tendered" INTEGER,
    "paidAt" DATETIME,
    "paidByStaffId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Invoice_patientRm_fkey" FOREIGN KEY ("patientRm") REFERENCES "Patient" ("rm") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Invoice_paidByStaffId_fkey" FOREIGN KEY ("paidByStaffId") REFERENCES "Staff" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "InvoiceItem" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "invoiceId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "qty" INTEGER NOT NULL,
    "unitPrice" INTEGER NOT NULL,
    CONSTRAINT "InvoiceItem_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CallEvent" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "point" TEXT NOT NULL,
    "calledAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "calledBy" TEXT,
    CONSTRAINT "CallEvent_calledBy_fkey" FOREIGN KEY ("calledBy") REFERENCES "Staff" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CallEventPatient" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "callEventId" INTEGER NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    CONSTRAINT "CallEventPatient_callEventId_fkey" FOREIGN KEY ("callEventId") REFERENCES "CallEvent" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "Staff_role_idx" ON "Staff"("role");

-- CreateIndex
CREATE UNIQUE INDEX "StaffSession_tokenHash_key" ON "StaffSession"("tokenHash");

-- CreateIndex
CREATE INDEX "StaffSession_staffId_idx" ON "StaffSession"("staffId");

-- CreateIndex
CREATE UNIQUE INDEX "Patient_phone_key" ON "Patient"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "Patient_nik_key" ON "Patient"("nik");

-- CreateIndex
CREATE UNIQUE INDEX "Patient_memberNo_key" ON "Patient"("memberNo");

-- CreateIndex
CREATE INDEX "Patient_name_idx" ON "Patient"("name");

-- CreateIndex
CREATE INDEX "PastVisit_patientRm_visitedOn_idx" ON "PastVisit"("patientRm", "visitedOn");

-- CreateIndex
CREATE UNIQUE INDEX "Booking_code_key" ON "Booking"("code");

-- CreateIndex
CREATE INDEX "Booking_date_time_idx" ON "Booking"("date", "time");

-- CreateIndex
CREATE INDEX "Booking_patientRm_idx" ON "Booking"("patientRm");

-- CreateIndex
CREATE UNIQUE INDEX "Drug_name_key" ON "Drug"("name");
CREATE UNIQUE INDEX "Drug_code_key" ON "Drug"("code");

-- CreateIndex
CREATE INDEX "Drug_name_idx" ON "Drug"("name");

-- CreateIndex
CREATE INDEX "StockMovement_drugId_createdAt_idx" ON "StockMovement"("drugId", "createdAt");

-- CreateIndex
CREATE INDEX "Prescription_bookingCode_idx" ON "Prescription"("bookingCode");

-- CreateIndex
CREATE INDEX "Prescription_status_idx" ON "Prescription"("status");

-- CreateIndex
CREATE INDEX "PrescriptionItem_prescriptionId_idx" ON "PrescriptionItem"("prescriptionId");

-- CreateIndex
CREATE UNIQUE INDEX "MedicalRecord_bookingCode_key" ON "MedicalRecord"("bookingCode");

-- CreateIndex
CREATE INDEX "MedicalRecord_patientRm_createdAt_idx" ON "MedicalRecord"("patientRm", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_invoiceNo_key" ON "Invoice"("invoiceNo");

-- CreateIndex
CREATE INDEX "Invoice_status_stage_idx" ON "Invoice"("status", "stage");

-- CreateIndex
CREATE INDEX "Invoice_bookingCode_idx" ON "Invoice"("bookingCode");

-- CreateIndex
CREATE INDEX "InvoiceItem_invoiceId_idx" ON "InvoiceItem"("invoiceId");

-- CreateIndex
CREATE INDEX "CallEvent_calledAt_idx" ON "CallEvent"("calledAt");

-- CreateIndex
CREATE UNIQUE INDEX "CallEventPatient_callEventId_code_key" ON "CallEventPatient"("callEventId", "code");

