CREATE TABLE "board_wip_limits" (
	"project_id" uuid NOT NULL,
	"column_key" text NOT NULL,
	"wip" integer NOT NULL,
	CONSTRAINT "board_wip_limits_project_id_column_key_pk" PRIMARY KEY("project_id","column_key")
);
--> statement-breakpoint
ALTER TABLE "cycles" ADD COLUMN "release_id" uuid;--> statement-breakpoint
ALTER TABLE "cycles" ADD COLUMN "cancelled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "enforce_dod" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "board_wip_limits" ADD CONSTRAINT "board_wip_limits_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cycles" ADD CONSTRAINT "cycles_release_id_releases_id_fk" FOREIGN KEY ("release_id") REFERENCES "public"."releases"("id") ON DELETE set null ON UPDATE no action;