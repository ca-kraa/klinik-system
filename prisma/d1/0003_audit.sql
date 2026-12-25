-- Log audit untuk API Pages Functions (sementara, menggantikan .data/audit-log.json).
CREATE TABLE IF NOT EXISTS "ClinicAudit" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "at" TEXT NOT NULL,
    "actor" TEXT NOT NULL DEFAULT '{}',
    "action" TEXT NOT NULL,
    "detail" TEXT,
    "method" TEXT,
    "status" INTEGER
);
CREATE INDEX IF NOT EXISTS "ClinicAudit_at_idx" ON "ClinicAudit" ("at");
