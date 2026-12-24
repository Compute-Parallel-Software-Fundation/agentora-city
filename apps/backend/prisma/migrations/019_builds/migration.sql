ALTER TABLE "Activity" ADD COLUMN "buildId" TEXT;
CREATE UNIQUE INDEX "Activity_buildId_type_key" ON "Activity" ("buildId","type");
INSERT INTO "Wallet" ("id","balance") VALUES ('build:cedres',0), ('build:atelier',0);
