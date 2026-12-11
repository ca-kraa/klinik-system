-- Katalog layanan dan layanan per kunjungan (dipakai saat pembayaran).

CREATE TABLE IF NOT EXISTS "Service" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "name" TEXT NOT NULL,
  "category" TEXT NOT NULL DEFAULT '',
  "defaultPrice" INTEGER NOT NULL DEFAULT 0,
  "note" TEXT,
  "active" INTEGER NOT NULL DEFAULT 1,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "Service_active_idx" ON "Service" ("active");

CREATE TABLE IF NOT EXISTS "VisitService" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "invoiceId" TEXT NOT NULL,
  "serviceId" TEXT,
  "name" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL DEFAULT 1,
  "unitPrice" INTEGER NOT NULL DEFAULT 0,
  "note" TEXT,
  "createdBy" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VisitService_invoiceId_fkey"
    FOREIGN KEY ("invoiceId") REFERENCES "Invoice" ("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "VisitService_serviceId_fkey"
    FOREIGN KEY ("serviceId") REFERENCES "Service" ("id")
    ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "VisitService_invoiceId_idx" ON "VisitService" ("invoiceId");
CREATE INDEX IF NOT EXISTS "VisitService_serviceId_idx" ON "VisitService" ("serviceId");
