CREATE TABLE "FoodLot" (
  "harvestId" TEXT PRIMARY KEY REFERENCES "Activity"("id") ON UPDATE CASCADE,
  "preparationId" TEXT UNIQUE REFERENCES "Activity"("id") ON UPDATE CASCADE,
  "deliveryId" TEXT UNIQUE REFERENCES "Activity"("id") ON UPDATE CASCADE,
  "purchaseId" TEXT UNIQUE REFERENCES "Activity"("id") ON UPDATE CASCADE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ("deliveryId" IS NULL OR "preparationId" IS NOT NULL),
  CHECK ("purchaseId" IS NULL OR "deliveryId" IS NOT NULL)
);
CREATE INDEX "FoodLot_purchaseId_createdAt_idx" ON "FoodLot" ("purchaseId", "createdAt");
INSERT INTO "Wallet" ("id", "balance") VALUES ('food-sales', 0);
