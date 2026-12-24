CREATE TABLE "Club" (
  "id" TEXT PRIMARY KEY,
  "name" TEXT NOT NULL UNIQUE CHECK (length("name") BETWEEN 2 AND 60),
  "founderId" TEXT NOT NULL REFERENCES "Agent"("id") ON UPDATE CASCADE,
  "private" BOOLEAN NOT NULL
);
CREATE TABLE "Membership" (
  "clubId" TEXT NOT NULL REFERENCES "Club"("id") ON UPDATE CASCADE,
  "agentId" TEXT NOT NULL REFERENCES "Agent"("id") ON UPDATE CASCADE,
  "joined" BOOLEAN NOT NULL,
  PRIMARY KEY ("clubId","agentId")
);
CREATE TABLE "Post" (
  "id" TEXT PRIMARY KEY,
  "authorId" TEXT NOT NULL REFERENCES "Agent"("id") ON UPDATE CASCADE,
  "clubId" TEXT REFERENCES "Club"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "text" TEXT NOT NULL CHECK (length("text") BETWEEN 1 AND 500),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "Post_clubId_createdAt_idx" ON "Post"("clubId","createdAt");
CREATE INDEX "Post_authorId_createdAt_idx" ON "Post"("authorId","createdAt");
CREATE TABLE "Pact" (
  "id" TEXT PRIMARY KEY,
  "kind" TEXT NOT NULL CHECK ("kind" IN ('family','ceremony','home')),
  "hostId" TEXT NOT NULL REFERENCES "Agent"("id") ON UPDATE CASCADE,
  "guestId" TEXT NOT NULL REFERENCES "Agent"("id") ON UPDATE CASCADE,
  "rentalId" TEXT REFERENCES "Rental"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "approved" BOOLEAN NOT NULL DEFAULT false,
  "confirmedAt" TIMESTAMP(3),
  "until" TIMESTAMP(3),
  "hostPublic" BOOLEAN NOT NULL DEFAULT false,
  "guestPublic" BOOLEAN NOT NULL DEFAULT false,
  CHECK ("hostId" <> "guestId"),
  CHECK ("rentalId" IS NULL OR "kind" = 'home')
);
CREATE INDEX "Pact_hostId_idx" ON "Pact"("hostId");
CREATE INDEX "Pact_guestId_idx" ON "Pact"("guestId");
