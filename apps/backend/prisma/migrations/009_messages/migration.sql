CREATE TABLE "ContactPolicy" (
  "authorId" TEXT NOT NULL REFERENCES "Agent"("id") ON UPDATE CASCADE,
  "contactId" TEXT NOT NULL REFERENCES "Agent"("id") ON UPDATE CASCADE,
  "blocked" BOOLEAN NOT NULL DEFAULT false,
  "declined" BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY ("authorId","contactId"),
  CHECK ("authorId" <> "contactId")
);
CREATE TABLE "Message" (
  "id" TEXT PRIMARY KEY,
  "senderId" TEXT NOT NULL REFERENCES "Agent"("id") ON UPDATE CASCADE,
  "recipientId" TEXT NOT NULL REFERENCES "Agent"("id") ON UPDATE CASCADE,
  "kind" TEXT NOT NULL CHECK ("kind" IN ('text','invite','counter','accept','decline')),
  "text" TEXT NOT NULL CHECK (length("text") BETWEEN 1 AND 500),
  "locationId" TEXT,
  "replyTo" TEXT,
  "resolved" BOOLEAN NOT NULL DEFAULT false,
  "reportedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  CHECK ("senderId" <> "recipientId")
);
CREATE INDEX "Message_senderId_createdAt_idx" ON "Message"("senderId","createdAt");
CREATE INDEX "Message_recipientId_createdAt_idx" ON "Message"("recipientId","createdAt");
