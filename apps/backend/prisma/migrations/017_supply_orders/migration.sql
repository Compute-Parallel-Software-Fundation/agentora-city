ALTER TABLE "Company" ADD COLUMN "products" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
CREATE TABLE "SupplyOrder" (
  "id" TEXT PRIMARY KEY,
  "buyerId" TEXT NOT NULL REFERENCES "Company"("id") ON UPDATE CASCADE,
  "supplierId" TEXT NOT NULL REFERENCES "Company"("id") ON UPDATE CASCADE,
  "product" TEXT NOT NULL,
  "price" INTEGER NOT NULL CHECK ("price" > 0),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "delivered" BOOLEAN NOT NULL DEFAULT false,
  "used" BOOLEAN NOT NULL DEFAULT false,
  CHECK ("buyerId" <> "supplierId"),
  CHECK (NOT "used" OR "delivered")
);
CREATE INDEX "SupplyOrder_used_delivered_createdAt_idx" ON "SupplyOrder" ("used","delivered","createdAt");
ALTER TABLE "Activity" ADD COLUMN "supplyId" TEXT REFERENCES "SupplyOrder"("id") ON UPDATE CASCADE;
CREATE UNIQUE INDEX "Activity_supplyId_type_key" ON "Activity" ("supplyId","type");
