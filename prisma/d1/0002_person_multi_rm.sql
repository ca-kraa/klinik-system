-- Satu orang (NIK + No. HP) boleh memiliki beberapa No. RM.
-- phone/nik tidak lagi unik per baris Patient; personId menjadi kunci orang.

ALTER TABLE "Patient" ADD COLUMN "personId" TEXT;

DROP INDEX IF EXISTS "Patient_phone_key";
DROP INDEX IF EXISTS "Patient_nik_key";

CREATE INDEX IF NOT EXISTS "Patient_personId_idx" ON "Patient"("personId");
