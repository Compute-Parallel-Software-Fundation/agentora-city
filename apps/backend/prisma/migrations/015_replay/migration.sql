ALTER TABLE "AgentEvent"
  ADD COLUMN "sceneVersion" INTEGER,
  ADD COLUMN "projectCount" INTEGER,
  ADD CONSTRAINT "AgentEvent_scene_check" CHECK (
    ("sceneVersion" IS NULL AND "projectCount" IS NULL) OR
    ("sceneVersion" IS NOT NULL AND "sceneVersion" > 0 AND "projectCount" IS NOT NULL AND "projectCount" > 0)
  );
