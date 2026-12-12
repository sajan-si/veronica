-- Some early deployments already have the consumption and usage tables.
-- Keep old migration checksums intact and make a clean database converge.
BEGIN;
ALTER TABLE "UserProfile" ADD COLUMN IF NOT EXISTS "household" JSONB;
ALTER TABLE "ProductSearch" ADD COLUMN IF NOT EXISTS "clientRequestId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "ProductSearch_clientRequestId_key" ON "ProductSearch"("clientRequestId");
CREATE TABLE IF NOT EXISTS "FoodConsumption" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "UserProfile"("userId") ON DELETE CASCADE ON UPDATE CASCADE,
  "productName" TEXT NOT NULL,
  "portion" DOUBLE PRECISION NOT NULL,
  "unit" TEXT NOT NULL,
  "nutrition" JSONB NOT NULL,
  "consumedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "FoodConsumption_userId_consumedAt_idx" ON "FoodConsumption"("userId","consumedAt");
CREATE TABLE IF NOT EXISTS "ApiUsage" (
  "key" TEXT PRIMARY KEY,
  "count" INTEGER NOT NULL DEFAULT 0,
  "expiresAt" TIMESTAMP(3) NOT NULL
);
COMMIT;
