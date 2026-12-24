ALTER TABLE "Player" ALTER COLUMN "passwordHash" DROP NOT NULL;
ALTER TABLE "Player" ADD COLUMN "supabaseUserId" UUID;
CREATE UNIQUE INDEX "Player_supabaseUserId_key" ON "Player"("supabaseUserId");
ALTER TABLE "Session" ADD COLUMN "authProvider" TEXT NOT NULL DEFAULT 'local';
