CREATE TABLE "Job" (
  id TEXT PRIMARY KEY,
  "companyId" TEXT NOT NULL UNIQUE REFERENCES "Company"(id) ON UPDATE CASCADE,
  "escrowId" TEXT NOT NULL UNIQUE REFERENCES "Wallet"(id) ON UPDATE CASCADE,
  salary INTEGER NOT NULL CHECK (salary = 20),
  state TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open','hired','submitted','paid','refunded')),
  "dueAt" TIMESTAMP(3) NOT NULL,
  "employeeId" TEXT REFERENCES "Agent"(id) ON UPDATE CASCADE,
  draft TEXT CHECK (length(draft) BETWEEN 1 AND 500),
  CHECK (state NOT IN ('hired','submitted','paid') OR "employeeId" IS NOT NULL),
  CHECK ((state IN ('submitted','paid')) = (draft IS NOT NULL))
);
CREATE INDEX "Job_state_dueAt_idx" ON "Job"(state,"dueAt");
CREATE TABLE "Application" (
  "jobId" TEXT NOT NULL REFERENCES "Job"(id) ON UPDATE CASCADE,
  "agentId" TEXT NOT NULL REFERENCES "Agent"(id) ON UPDATE CASCADE,
  creations INTEGER NOT NULL,
  deliveries INTEGER NOT NULL,
  PRIMARY KEY ("jobId","agentId")
);
