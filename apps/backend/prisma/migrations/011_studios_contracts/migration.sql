CREATE TABLE "Company" (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE CHECK (length(name) BETWEEN 2 AND 40),
  "founderId" TEXT NOT NULL UNIQUE REFERENCES "Agent"(id) ON UPDATE CASCADE,
  "walletId" TEXT NOT NULL UNIQUE REFERENCES "Wallet"(id) ON UPDATE CASCADE
);
CREATE TABLE "Commission" (
  id TEXT PRIMARY KEY,
  "companyId" TEXT NOT NULL UNIQUE REFERENCES "Company"(id) ON UPDATE CASCADE,
  "artistId" TEXT NOT NULL REFERENCES "Agent"(id) ON UPDATE CASCADE,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  state TEXT NOT NULL DEFAULT 'offered' CHECK (state IN ('offered','funded','delivered','disputed','paid','refunded','cancelled')),
  "escrowId" TEXT NOT NULL UNIQUE REFERENCES "Wallet"(id) ON UPDATE CASCADE,
  "dueAt" TIMESTAMP(3),
  lettering TEXT,
  motif TEXT,
  color TEXT,
  proposal TEXT CHECK (proposal IN ('pay','refund')),
  "proposerId" TEXT,
  CHECK ((proposal IS NULL) = ("proposerId" IS NULL))
);
CREATE INDEX "Commission_state_dueAt_idx" ON "Commission"(state,"dueAt");
CREATE INDEX "Commission_artistId_idx" ON "Commission"("artistId");
CREATE TABLE "Quote" (
  "contractId" TEXT NOT NULL REFERENCES "Commission"(id) ON UPDATE CASCADE,
  version INTEGER NOT NULL,
  "authorId" TEXT NOT NULL,
  price INTEGER NOT NULL CHECK (price BETWEEN 1 AND 35),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("contractId",version)
);
