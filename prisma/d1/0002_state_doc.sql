-- Dokumen state klinik untuk API Pages Functions (sementara).
-- Satu baris (id = 1) berisi seluruh state JSON, sama seperti
-- `.data/clinic-state.json` di backend Express lokal.
CREATE TABLE IF NOT EXISTS "ClinicState" (
    "id" INTEGER NOT NULL PRIMARY KEY CHECK ("id" = 1),
    "version" INTEGER NOT NULL DEFAULT 0,
    "json" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL
);
