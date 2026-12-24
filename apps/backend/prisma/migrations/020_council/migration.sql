INSERT INTO "Wallet" ("id","balance") VALUES ('municipality',0);
CREATE TABLE "Council" (
  "term" INTEGER PRIMARY KEY,
  "electedAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "mayorId" TEXT NOT NULL,
  "mayorName" TEXT NOT NULL,
  "votes" INTEGER NOT NULL,
  "voters" INTEGER NOT NULL,
  "proposal" TEXT NOT NULL CHECK ("proposal" IN ('delivery','construction')),
  "yes" INTEGER NOT NULL,
  "spent" INTEGER NOT NULL DEFAULT 0 CHECK ("spent" BETWEEN 0 AND 30 AND "spent" % 5 = 0)
);
