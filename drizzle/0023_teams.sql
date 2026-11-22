-- Teams and roles. Every project belongs to a team, every user joins the Default
-- team, and the two instance-wide member toggles move onto that team as flags.
-- Teams are a new budget pool, so the audit log gets a team_id, backfilled from the
-- project in the same batched way as 0022. The effective config of every existing
-- token is unchanged: the new team layer starts with all inline values NULL.
CREATE TABLE "team" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"allowed_providers" text[],
	"allowed_models" text[],
	"preferred_provider" text,
	"rate_limit_per_minute" integer,
	"daily_budget_usd" numeric(12, 4),
	"monthly_budget_usd" numeric(12, 4),
	"cache_ttl_seconds" integer,
	"members_can_create_tokens" boolean DEFAULT true NOT NULL,
	"members_can_manage_projects" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"deleted_at" timestamp,
	CONSTRAINT "team_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "team_member" (
	"team_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "team_member_team_id_user_id_pk" PRIMARY KEY("team_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "team_member" ADD CONSTRAINT "team_member_team_id_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_member" ADD CONSTRAINT "team_member_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "team_member_user_idx" ON "team_member" USING btree ("user_id");--> statement-breakpoint
-- The Default team takes its flags from the old settings row. Without a row, the
-- old column defaults (both off) apply.
INSERT INTO "team" ("name", "slug", "members_can_create_tokens", "members_can_manage_projects")
SELECT 'Default', 'default',
	coalesce((SELECT "members_can_manage_tokens" FROM "settings" WHERE "id" = 1), false),
	coalesce((SELECT "members_can_manage_services" FROM "settings" WHERE "id" = 1), false);--> statement-breakpoint
-- Org admins become team admins, everyone else a plain member.
INSERT INTO "team_member" ("team_id", "user_id", "role")
SELECT t."id", u."id", CASE WHEN u."role" IN ('owner', 'admin') THEN 'admin' ELSE 'member' END
FROM "user" AS u
CROSS JOIN (SELECT "id" FROM "team" WHERE "slug" = 'default') AS t;--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "team_id" uuid;--> statement-breakpoint
UPDATE "project" SET "team_id" = (SELECT "id" FROM "team" WHERE "slug" = 'default');--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_team_id_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."team"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_log" ADD COLUMN "team_id" uuid;--> statement-breakpoint
-- Walks audit_log by primary key in ranges of 50k rows, like 0022. Rows without a
-- project (org-level admin actions) keep a NULL team.
DO $$
DECLARE
	batch_size constant integer := 50000;
	cursor_id uuid := '00000000-0000-0000-0000-000000000000';
	upper_id uuid;
BEGIN
	LOOP
		SELECT "id" INTO upper_id FROM (
			SELECT "id" FROM "audit_log" WHERE "id" > cursor_id ORDER BY "id" LIMIT batch_size
		) AS batch ORDER BY "id" DESC LIMIT 1;
		EXIT WHEN upper_id IS NULL;
		UPDATE "audit_log" AS a SET "team_id" = p."team_id"
			FROM "project" AS p
			WHERE p."id" = a."project_id"
				AND a."id" > cursor_id
				AND a."id" <= upper_id;
		cursor_id := upper_id;
	END LOOP;
END
$$;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_team_id_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."team"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_log_team_created_idx" ON "audit_log" USING btree ("team_id","created_at");--> statement-breakpoint
ALTER TABLE "invitation" ADD COLUMN "team_id" uuid;--> statement-breakpoint
ALTER TABLE "invitation" ADD COLUMN "team_role" text;--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_team_id_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."team"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settings" DROP COLUMN "members_can_manage_tokens";--> statement-breakpoint
ALTER TABLE "settings" DROP COLUMN "members_can_manage_services";
