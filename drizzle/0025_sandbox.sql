ALTER TABLE "project" ADD COLUMN "owner_user_id" uuid;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "sandbox_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "sandbox_monthly_budget_usd" numeric(12, 4) DEFAULT '10' NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "sandbox_token_ttl_days" integer DEFAULT 7 NOT NULL;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_owner_user_id_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "project_sandbox_owner_uidx" ON "project" USING btree ("owner_user_id") WHERE "project"."type" = 'sandbox' and "project"."deleted_at" is null;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_ownership_check" CHECK (("project"."type" = 'sandbox' and "project"."owner_user_id" is not null and "project"."team_id" is null) or ("project"."type" <> 'sandbox' and "project"."owner_user_id" is null and "project"."team_id" is not null));