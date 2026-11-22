-- Environments: project -> environment -> token.
-- Every existing project gets one `production` environment (the default). The
-- project's pinned provider secret moves down into it, every token and audit row
-- is pointed at that environment, and the project column is dropped. The
-- environment's own limit columns start NULL (inherit), so effective limits are
-- unchanged by this migration; only the new layer exists, empty.

CREATE TABLE "environment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"allowed_providers" text[],
	"allowed_models" text[],
	"preferred_provider" text,
	"rate_limit_per_minute" integer,
	"daily_budget_usd" numeric(12, 4),
	"monthly_budget_usd" numeric(12, 4),
	"cache_ttl_seconds" integer,
	"provider_secret_id" uuid,
	"log_bodies" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"deleted_at" timestamp
);
--> statement-breakpoint
ALTER TABLE "environment" ADD CONSTRAINT "environment_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "environment" ADD CONSTRAINT "environment_provider_secret_id_provider_secret_id_fk" FOREIGN KEY ("provider_secret_id") REFERENCES "public"."provider_secret"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
INSERT INTO "environment" ("project_id", "name", "slug", "is_default", "provider_secret_id", "created_at")
SELECT "id", 'production', 'production', true, "provider_secret_id", "created_at" FROM "project";--> statement-breakpoint
CREATE UNIQUE INDEX "environment_project_slug_uidx" ON "environment" USING btree ("project_id", "slug") WHERE "environment"."deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "environment_project_default_uidx" ON "environment" USING btree ("project_id") WHERE "environment"."is_default" = true;--> statement-breakpoint
ALTER TABLE "project" DROP COLUMN "provider_secret_id";--> statement-breakpoint
ALTER TABLE "machine_token" ADD COLUMN "environment_id" uuid;--> statement-breakpoint
UPDATE "machine_token" AS t SET "environment_id" = e."id" FROM "environment" AS e WHERE e."project_id" = t."project_id" AND e."is_default" = true;--> statement-breakpoint
ALTER TABLE "machine_token" ALTER COLUMN "environment_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "machine_token" ADD CONSTRAINT "machine_token_environment_id_environment_id_fk" FOREIGN KEY ("environment_id") REFERENCES "public"."environment"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "machine_token_environment_idx" ON "machine_token" USING btree ("environment_id");--> statement-breakpoint
ALTER TABLE "audit_log" ADD COLUMN "environment_id" uuid;--> statement-breakpoint
-- Backfilled from the project rather than the token: at this point every project
-- has exactly one environment, so all its spend belongs to production, including
-- rows whose token has since been deleted (token_id NULL).
-- audit_log can hold hundreds of millions of rows, so the backfill walks the primary
-- key in ranges of 50k rows instead of one UPDATE over the whole table. Each range is
-- a separate UPDATE statement, so the per-statement work and memory stay bounded.
-- Caveat: drizzle runs the whole migration in one transaction, so row locks from
-- earlier batches are only released at COMMIT. Batching bounds statement size,
-- not lock duration.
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
		UPDATE "audit_log" AS a SET "environment_id" = e."id"
			FROM "environment" AS e
			WHERE e."project_id" = a."project_id"
				AND e."is_default" = true
				AND a."id" > cursor_id
				AND a."id" <= upper_id;
		cursor_id := upper_id;
	END LOOP;
END
$$;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_environment_id_environment_id_fk" FOREIGN KEY ("environment_id") REFERENCES "public"."environment"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_log_environment_created_idx" ON "audit_log" USING btree ("environment_id", "created_at");
