ALTER TABLE "Agent" ADD COLUMN "leaseUntil" TIMESTAMP(3);
CREATE INDEX "Activity_status_type_idx" ON "Activity" ("status", "type");
