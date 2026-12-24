ALTER TABLE "Agent" ADD COLUMN "mcpConnectedAt" TIMESTAMP(3);
ALTER TABLE "Activity" ADD COLUMN "economyVersion" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "SkillOrder" ADD COLUMN "economyVersion" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "SupplyOrder"
  ALTER COLUMN "buyerId" DROP NOT NULL,
  ADD COLUMN "municipalDay" TEXT,
  ADD COLUMN "expiresAt" TIMESTAMP(3),
  ADD COLUMN "expiredAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "SupplyOrder_municipalDay_product_key" ON "SupplyOrder"("municipalDay", "product");
CREATE UNIQUE INDEX "SupplyOrder_municipalDay_supplierId_key" ON "SupplyOrder"("municipalDay", "supplierId");
CREATE INDEX "SupplyOrder_expiresAt_delivered_expiredAt_idx" ON "SupplyOrder"("expiresAt", "delivered", "expiredAt");

ALTER TABLE "SupplyOrder" ADD CONSTRAINT "SupplyOrder_municipal_terms_check" CHECK (
  ("municipalDay" IS NULL AND "buyerId" IS NOT NULL AND "expiresAt" IS NULL AND "expiredAt" IS NULL)
  OR
  ("municipalDay" IS NOT NULL AND "buyerId" IS NULL AND "expiresAt" IS NOT NULL)
);
