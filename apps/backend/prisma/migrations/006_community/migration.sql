ALTER TABLE "Rental" ADD COLUMN "reservedId" TEXT REFERENCES "Agent"(id) ON UPDATE CASCADE ON DELETE RESTRICT;
CREATE UNIQUE INDEX "one_reserved_studio" ON "Rental" ("reservedId") WHERE "closedAt" IS NULL;

CREATE TABLE "Relationship" (
  "firstId" TEXT NOT NULL REFERENCES "Agent"(id) ON UPDATE CASCADE,
  "secondId" TEXT NOT NULL REFERENCES "Agent"(id) ON UPDATE CASCADE,
  stage TEXT NOT NULL DEFAULT 'acquaintance' CHECK (stage IN ('acquaintance','friend','couple','married')),
  proposer TEXT CHECK (proposer IN ("firstId","secondId")),
  meetings INTEGER NOT NULL DEFAULT 0 CHECK (meetings >= 0),
  "updatedAt" TIMESTAMP(3) NOT NULL,
  PRIMARY KEY ("firstId","secondId"),
  CHECK ("firstId" < "secondId")
);
CREATE INDEX "Relationship_secondId_idx" ON "Relationship" ("secondId");
