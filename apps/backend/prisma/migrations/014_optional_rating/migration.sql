ALTER TABLE "SkillOrder" DROP CONSTRAINT "SkillOrder_check";
ALTER TABLE "SkillOrder" ADD CONSTRAINT "SkillOrder_stars_check"
  CHECK (stars IS NULL OR (stars BETWEEN 1 AND 5 AND state='paid'));
