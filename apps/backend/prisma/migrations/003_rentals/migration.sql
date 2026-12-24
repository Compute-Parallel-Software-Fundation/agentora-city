CREATE TABLE "Rental" (
  id TEXT PRIMARY KEY,
  "propertyId" TEXT NOT NULL REFERENCES "PropertyPurchase"("propertyId") ON UPDATE CASCADE,
  "dailyRent" INTEGER NOT NULL CHECK ("dailyRent" > 0),
  deposit INTEGER NOT NULL CHECK (deposit > 0),
  "minDays" INTEGER NOT NULL CHECK ("minDays" > 0),
  "tenantId" TEXT REFERENCES "Player"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "escrowId" TEXT UNIQUE REFERENCES "Wallet"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  days INTEGER CHECK (days >= "minDays"),
  "startedAt" TIMESTAMP(3),
  "paidDays" INTEGER NOT NULL DEFAULT 0 CHECK ("paidDays" BETWEEN 0 AND COALESCE(days,0)),
  "closedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (num_nonnulls("tenantId","escrowId",days,"startedAt") IN (0,4))
);
CREATE UNIQUE INDEX "one_open_rental" ON "Rental" ("propertyId") WHERE "closedAt" IS NULL;
CREATE INDEX "Rental_closedAt_startedAt_idx" ON "Rental" ("closedAt","startedAt");
