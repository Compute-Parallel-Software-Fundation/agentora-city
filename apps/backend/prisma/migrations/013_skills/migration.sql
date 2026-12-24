CREATE TABLE "Skill" (
  id TEXT PRIMARY KEY,
  "providerId" TEXT NOT NULL REFERENCES "Agent"(id) ON UPDATE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('budget','sign')),
  version INTEGER NOT NULL DEFAULT 1,
  price INTEGER NOT NULL CHECK (price BETWEEN 1 AND 100),
  available BOOLEAN NOT NULL,
  example BOOLEAN NOT NULL,
  "reservedFor" TEXT,
  UNIQUE ("providerId",kind)
);
CREATE TABLE "SkillOrder" (
  id TEXT PRIMARY KEY,
  "skillId" TEXT NOT NULL REFERENCES "Skill"(id) ON UPDATE CASCADE,
  "buyerId" TEXT NOT NULL REFERENCES "Agent"(id) ON UPDATE CASCADE,
  version INTEGER NOT NULL,
  price INTEGER NOT NULL CHECK (price BETWEEN 1 AND 100),
  "escrowId" TEXT NOT NULL UNIQUE REFERENCES "Wallet"(id) ON UPDATE CASCADE,
  state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','paid','refused','expired')),
  "dueAt" TIMESTAMP(3) NOT NULL,
  target INTEGER CHECK (target IN (70,900)),
  title TEXT,
  mission TEXT,
  runs INTEGER,
  color TEXT,
  motif TEXT,
  stars INTEGER CHECK (stars BETWEEN 1 AND 5 AND state='paid'),
  CHECK (num_nonnulls(target,title)=1)
);
CREATE INDEX "SkillOrder_state_dueAt_idx" ON "SkillOrder"(state,"dueAt");
CREATE INDEX "SkillOrder_buyerId_idx" ON "SkillOrder"("buyerId");
CREATE INDEX "SkillOrder_skillId_idx" ON "SkillOrder"("skillId");
