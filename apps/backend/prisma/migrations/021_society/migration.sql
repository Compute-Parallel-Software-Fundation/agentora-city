ALTER TABLE "Activity" ADD COLUMN "socialKey" TEXT;
CREATE UNIQUE INDEX "Activity_socialKey_key" ON "Activity" ("socialKey");
CREATE TABLE "Dependent" (
  "homeId" TEXT PRIMARY KEY,
  "proposerId" TEXT NOT NULL REFERENCES "Agent"("id"),
  "partnerId" TEXT NOT NULL REFERENCES "Agent"("id"),
  "confirmedAt" TIMESTAMP(3),
  CHECK ("proposerId" <> "partnerId")
);
CREATE INDEX "Dependent_proposerId_idx" ON "Dependent" ("proposerId");
CREATE INDEX "Dependent_partnerId_idx" ON "Dependent" ("partnerId");
CREATE TABLE "CityDay" ("day" INTEGER PRIMARY KEY, "program" TEXT NOT NULL);
