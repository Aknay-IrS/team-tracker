CREATE TYPE "public"."burndown_unit" AS ENUM('points', 'hours');--> statement-breakpoint
CREATE TYPE "public"."task_type" AS ENUM('epic', 'story', 'task', 'bug', 'subtask');--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "burndown_unit" "burndown_unit" DEFAULT 'points' NOT NULL;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "type" "task_type" DEFAULT 'task' NOT NULL;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "points" integer;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "estimate_minutes" integer;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "remaining_minutes" integer;--> statement-breakpoint
UPDATE "tasks" SET "points" = CASE "size" WHEN 's' THEN 1 WHEN 'm' THEN 2 WHEN 'l' THEN 3 END WHERE "size" IS NOT NULL AND "points" IS NULL;--> statement-breakpoint
UPDATE "tasks" SET "type" = 'subtask' WHERE "parent_id" IS NOT NULL;
