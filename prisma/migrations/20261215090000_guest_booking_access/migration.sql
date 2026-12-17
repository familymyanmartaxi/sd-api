-- AlterTable: make userId optional, add guest access fields
ALTER TABLE "booking" ALTER COLUMN "userId" DROP NOT NULL;

-- Add columns as nullable first, backfill, then set NOT NULL
ALTER TABLE "booking" ADD COLUMN IF NOT EXISTS "accessToken" TEXT;
ALTER TABLE "booking" ADD COLUMN IF NOT EXISTS "contactPhone" TEXT;

-- Backfill without pgcrypto (portable across local Postgres installs)
UPDATE "booking" b
SET
  "accessToken" = COALESCE(
    b."accessToken",
    replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
  ),
  "contactPhone" = COALESCE(
    b."contactPhone",
    (
      SELECT bt.phone
      FROM "booking_traveller" bt
      WHERE bt."bookingId" = b.id
      ORDER BY bt."createdAt" ASC
      LIMIT 1
    ),
    'UNKNOWN'
  )
WHERE b."accessToken" IS NULL OR b."contactPhone" IS NULL;

ALTER TABLE "booking" ALTER COLUMN "accessToken" SET NOT NULL;
ALTER TABLE "booking" ALTER COLUMN "contactPhone" SET NOT NULL;

DROP INDEX IF EXISTS "booking_userId_status_createdAt_idx";
CREATE INDEX "booking_userId_status_createdAt_idx" ON "booking"("userId", "status", "createdAt");
CREATE INDEX IF NOT EXISTS "booking_contactPhone_createdAt_idx" ON "booking"("contactPhone", "createdAt");

CREATE UNIQUE INDEX IF NOT EXISTS "booking_accessToken_key" ON "booking"("accessToken");

-- FK: change Restrict on user to SetNull behavior by dropping/re-adding
ALTER TABLE "booking" DROP CONSTRAINT IF EXISTS "booking_userId_fkey";
ALTER TABLE "booking" ADD CONSTRAINT "booking_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
