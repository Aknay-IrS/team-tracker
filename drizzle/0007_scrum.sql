CREATE TYPE "public"."field_kind" AS ENUM('text', 'number', 'select', 'date', 'checkbox');--> statement-breakpoint
CREATE TYPE "public"."retro_kind" AS ENUM('went_well', 'to_improve', 'action');--> statement-breakpoint
CREATE TABLE "poker_rounds" (
	"task_id" uuid PRIMARY KEY NOT NULL,
	"round" integer DEFAULT 1 NOT NULL,
	"revealed" boolean DEFAULT false NOT NULL,
	"started_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "poker_votes" (
	"task_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"round" integer NOT NULL,
	"value" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "poker_votes_task_id_user_id_round_pk" PRIMARY KEY("task_id","user_id","round")
);
--> statement-breakpoint
CREATE TABLE "project_fields" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" "field_kind" NOT NULL,
	"options" text,
	"required_for_done" boolean DEFAULT false NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "project_transitions" (
	"project_id" uuid NOT NULL,
	"from_status" "task_status" NOT NULL,
	"to_status" "task_status" NOT NULL,
	CONSTRAINT "project_transitions_project_id_from_status_to_status_pk" PRIMARY KEY("project_id","from_status","to_status")
);
--> statement-breakpoint
CREATE TABLE "retro_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cycle_id" uuid NOT NULL,
	"kind" "retro_kind" NOT NULL,
	"text" text NOT NULL,
	"author_id" uuid,
	"task_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "retro_votes" (
	"item_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	CONSTRAINT "retro_votes_item_id_user_id_pk" PRIMARY KEY("item_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "sprint_capacity" (
	"cycle_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"days_off" integer DEFAULT 0 NOT NULL,
	"hours_per_day" double precision DEFAULT 6 NOT NULL,
	CONSTRAINT "sprint_capacity_cycle_id_user_id_pk" PRIMARY KEY("cycle_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "task_dod_checks" (
	"task_id" uuid NOT NULL,
	"item_key" text NOT NULL,
	"user_id" uuid,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_dod_checks_task_id_item_key_pk" PRIMARY KEY("task_id","item_key")
);
--> statement-breakpoint
CREATE TABLE "task_field_values" (
	"task_id" uuid NOT NULL,
	"field_id" uuid NOT NULL,
	"value" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_field_values_task_id_field_id_pk" PRIMARY KEY("task_id","field_id")
);
--> statement-breakpoint
ALTER TABLE "cycles" ADD COLUMN "goal" text;--> statement-breakpoint
ALTER TABLE "cycles" ADD COLUMN "goal_met" boolean;--> statement-breakpoint
ALTER TABLE "cycles" ADD COLUMN "review_notes" text;--> statement-breakpoint
ALTER TABLE "cycles" ADD COLUMN "started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "product_goal" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "definition_of_done" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "product_owner_id" uuid;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "scrum_master_id" uuid;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "rank" double precision;--> statement-breakpoint
ALTER TABLE "poker_rounds" ADD CONSTRAINT "poker_rounds_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "poker_rounds" ADD CONSTRAINT "poker_rounds_started_by_id_users_id_fk" FOREIGN KEY ("started_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "poker_votes" ADD CONSTRAINT "poker_votes_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "poker_votes" ADD CONSTRAINT "poker_votes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_fields" ADD CONSTRAINT "project_fields_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_transitions" ADD CONSTRAINT "project_transitions_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "retro_items" ADD CONSTRAINT "retro_items_cycle_id_cycles_id_fk" FOREIGN KEY ("cycle_id") REFERENCES "public"."cycles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "retro_items" ADD CONSTRAINT "retro_items_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "retro_items" ADD CONSTRAINT "retro_items_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "retro_votes" ADD CONSTRAINT "retro_votes_item_id_retro_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."retro_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "retro_votes" ADD CONSTRAINT "retro_votes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sprint_capacity" ADD CONSTRAINT "sprint_capacity_cycle_id_cycles_id_fk" FOREIGN KEY ("cycle_id") REFERENCES "public"."cycles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sprint_capacity" ADD CONSTRAINT "sprint_capacity_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_dod_checks" ADD CONSTRAINT "task_dod_checks_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_dod_checks" ADD CONSTRAINT "task_dod_checks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_field_values" ADD CONSTRAINT "task_field_values_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_field_values" ADD CONSTRAINT "task_field_values_field_id_project_fields_id_fk" FOREIGN KEY ("field_id") REFERENCES "public"."project_fields"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "project_fields_project_idx" ON "project_fields" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "retro_items_cycle_idx" ON "retro_items" USING btree ("cycle_id");--> statement-breakpoint
CREATE INDEX "task_field_values_field_idx" ON "task_field_values" USING btree ("field_id");--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_product_owner_id_users_id_fk" FOREIGN KEY ("product_owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_scrum_master_id_users_id_fk" FOREIGN KEY ("scrum_master_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
UPDATE "cycles" SET "started_at" = "start_date"::timestamptz WHERE "status" <> 'planned' AND "started_at" IS NULL;
