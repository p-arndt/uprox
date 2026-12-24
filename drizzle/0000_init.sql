CREATE TABLE "audit_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_user_id" uuid,
	"actor_email" text,
	"action" text NOT NULL,
	"target_type" text NOT NULL,
	"target_id" text,
	"target_name" text,
	"team_id" uuid,
	"project_id" uuid,
	"detail" text,
	"ip" text
);
--> statement-breakpoint
CREATE TABLE "budget_alert_state" (
	"scope_type" text NOT NULL,
	"scope_id" text NOT NULL,
	"budget_window" text NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"last_level" text NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "budget_alert_state_scope_type_scope_id_budget_window_pk" PRIMARY KEY("scope_type","scope_id","budget_window")
);
--> statement-breakpoint
CREATE TABLE "invitation" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"role_id" uuid NOT NULL,
	"scope_type" text NOT NULL,
	"team_id" uuid,
	"project_id" uuid,
	"status" text DEFAULT 'pending' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"inviter_id" uuid NOT NULL,
	CONSTRAINT "invitation_scope_check" CHECK ((scope_type = 'organization' and team_id is null and project_id is null) or (scope_type = 'team' and team_id is not null and project_id is null) or (scope_type = 'project' and team_id is null and project_id is not null))
);
--> statement-breakpoint
CREATE TABLE "model_alias" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"targets" text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "model_alias_name_unique" UNIQUE("name"),
	CONSTRAINT "model_alias_targets_check" CHECK (cardinality("model_alias"."targets") > 0)
);
--> statement-breakpoint
CREATE TABLE "model_price" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"is_default" boolean DEFAULT true NOT NULL,
	"model" text NOT NULL,
	"provider" text,
	"input_per_mtok" numeric(12, 4) NOT NULL,
	"output_per_mtok" numeric(12, 4) NOT NULL,
	"cache_read_per_mtok" numeric(12, 4),
	"cache_write_per_mtok" numeric(12, 4),
	"long_input_per_mtok" numeric(12, 4),
	"long_output_per_mtok" numeric(12, 4),
	"long_cache_read_per_mtok" numeric(12, 4),
	"long_cache_write_per_mtok" numeric(12, 4),
	"long_min_prompt_tokens" integer,
	"max_output_tokens" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "project" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team_id" uuid NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"description" text,
	"allowed_connections" uuid[],
	"allowed_models" text[],
	"daily_budget_usd" numeric(18, 9),
	"monthly_budget_usd" numeric(18, 9),
	"requests_per_minute" integer,
	"cache_ttl_seconds" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "project_limits_check" CHECK ((daily_budget_usd is null or daily_budget_usd > 0) and (monthly_budget_usd is null or monthly_budget_usd > 0) and (requests_per_minute is null or requests_per_minute > 0) and (cache_ttl_seconds is null or cache_ttl_seconds >= 0))
);
--> statement-breakpoint
CREATE TABLE "provider_connection" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"provider" text NOT NULL,
	"label" text NOT NULL,
	"base_url" text,
	"priority" integer DEFAULT 0 NOT NULL,
	"native_responses" boolean DEFAULT false NOT NULL,
	"encrypted_key" text NOT NULL,
	"key_hint" text,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "provider_connection_slug_unique" UNIQUE("slug"),
	CONSTRAINT "provider_connection_slug_check" CHECK ("provider_connection"."slug" ~ '^[a-z0-9][a-z0-9-]{0,62}$')
);
--> statement-breakpoint
CREATE TABLE "rate_limit_window" (
	"token_id" uuid NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"count" integer NOT NULL,
	CONSTRAINT "rate_limit_window_token_id_window_start_pk" PRIMARY KEY("token_id","window_start")
);
--> statement-breakpoint
CREATE TABLE "request_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"endpoint" text NOT NULL,
	"route" text NOT NULL,
	"team_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"token_id" uuid NOT NULL,
	"environment" text NOT NULL,
	"provider" text,
	"connection_id" uuid,
	"requested_model" text,
	"model" text,
	"status" text NOT NULL,
	"status_code" integer NOT NULL,
	"cost_usd" numeric(18, 9),
	"saved_usd" numeric(18, 9),
	"input_tokens" integer,
	"output_tokens" integer,
	"cache_read_tokens" integer,
	"cache_write_tokens" integer,
	"saved_input_tokens" integer,
	"saved_output_tokens" integer,
	"context_tier" text,
	"latency_ms" integer NOT NULL,
	"first_byte_ms" integer,
	"streamed" boolean DEFAULT false NOT NULL,
	"translated" boolean DEFAULT false NOT NULL,
	"ip" text,
	"detail" text
);
--> statement-breakpoint
CREATE TABLE "response_cache" (
	"cache_key" text PRIMARY KEY NOT NULL,
	"status_code" integer NOT NULL,
	"content_type" text NOT NULL,
	"response" text NOT NULL,
	"cost_usd" numeric(18, 9),
	"input_tokens" integer,
	"output_tokens" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "role" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"permissions" text[] NOT NULL,
	"built_in" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "role_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "role_binding" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"role_id" uuid NOT NULL,
	"scope_type" text NOT NULL,
	"team_id" uuid,
	"project_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "role_binding_scope_check" CHECK ((scope_type = 'organization' and team_id is null and project_id is null) or (scope_type = 'team' and team_id is not null and project_id is null) or (scope_type = 'project' and team_id is null and project_id is not null))
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"allowed_connections" uuid[],
	"allowed_models" text[],
	"daily_budget_usd" numeric(18, 9),
	"monthly_budget_usd" numeric(18, 9),
	"requests_per_minute" integer,
	"cache_ttl_seconds" integer,
	"tokens_recopyable_default" boolean DEFAULT false NOT NULL,
	"budget_alerts_enabled" boolean DEFAULT false NOT NULL,
	"budget_alert_threshold_pct" integer DEFAULT 80 NOT NULL,
	"budget_alert_email" text,
	"sso_signup_enabled" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "settings_singleton_check" CHECK ("settings"."id" = 1),
	CONSTRAINT "settings_limits_check" CHECK ((daily_budget_usd is null or daily_budget_usd > 0) and (monthly_budget_usd is null or monthly_budget_usd > 0) and (requests_per_minute is null or requests_per_minute > 0) and (cache_ttl_seconds is null or cache_ttl_seconds >= 0))
);
--> statement-breakpoint
CREATE TABLE "spend_counter" (
	"scope_type" text NOT NULL,
	"scope_id" text NOT NULL,
	"budget_window" text NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"spent_usd" numeric(18, 9) NOT NULL,
	CONSTRAINT "spend_counter_scope_type_scope_id_budget_window_window_start_pk" PRIMARY KEY("scope_type","scope_id","budget_window","window_start")
);
--> statement-breakpoint
CREATE TABLE "team" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"allowed_connections" uuid[],
	"allowed_models" text[],
	"daily_budget_usd" numeric(18, 9),
	"monthly_budget_usd" numeric(18, 9),
	"requests_per_minute" integer,
	"cache_ttl_seconds" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "team_limits_check" CHECK ((daily_budget_usd is null or daily_budget_usd > 0) and (monthly_budget_usd is null or monthly_budget_usd > 0) and (requests_per_minute is null or requests_per_minute > 0) and (cache_ttl_seconds is null or cache_ttl_seconds >= 0))
);
--> statement-breakpoint
CREATE TABLE "token" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"name" text NOT NULL,
	"environment" text DEFAULT 'production' NOT NULL,
	"display" text NOT NULL,
	"hashed_token" text NOT NULL,
	"encrypted_token" text,
	"endpoints" text[] DEFAULT '{}'::text[] NOT NULL,
	"allowed_connections" uuid[],
	"allowed_models" text[],
	"daily_budget_usd" numeric(18, 9),
	"monthly_budget_usd" numeric(18, 9),
	"requests_per_minute" integer,
	"cache_ttl_seconds" integer,
	"last_used_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "token_hashed_token_unique" UNIQUE("hashed_token"),
	CONSTRAINT "token_limits_check" CHECK ((daily_budget_usd is null or daily_budget_usd > 0) and (monthly_budget_usd is null or monthly_budget_usd > 0) and (requests_per_minute is null or requests_per_minute > 0) and (cache_ttl_seconds is null or cache_ttl_seconds >= 0))
);
--> statement-breakpoint
CREATE TABLE "account" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" uuid NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp,
	"refresh_token_expires_at" timestamp,
	"scope" text,
	"password" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rate_limit" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"count" integer NOT NULL,
	"last_request" bigint NOT NULL,
	CONSTRAINT "rate_limit_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"expires_at" timestamp NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" uuid NOT NULL,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_actor_user_id_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_role_id_role_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."role"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_team_id_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_inviter_id_user_id_fk" FOREIGN KEY ("inviter_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_team_id_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."team"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_connection" ADD CONSTRAINT "provider_connection_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rate_limit_window" ADD CONSTRAINT "rate_limit_window_token_id_token_id_fk" FOREIGN KEY ("token_id") REFERENCES "public"."token"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_binding" ADD CONSTRAINT "role_binding_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_binding" ADD CONSTRAINT "role_binding_role_id_role_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."role"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_binding" ADD CONSTRAINT "role_binding_team_id_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_binding" ADD CONSTRAINT "role_binding_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "token" ADD CONSTRAINT "token_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "token" ADD CONSTRAINT "token_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_log_created_idx" ON "audit_log" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "invitation_email_idx" ON "invitation" USING btree ("email");--> statement-breakpoint
CREATE UNIQUE INDEX "model_price_default_uidx" ON "model_price" USING btree ("model") WHERE "model_price"."is_default" = true;--> statement-breakpoint
CREATE UNIQUE INDEX "model_price_custom_uidx" ON "model_price" USING btree ("model") WHERE "model_price"."is_default" = false;--> statement-breakpoint
CREATE UNIQUE INDEX "project_team_slug_uidx" ON "project" USING btree ("team_id","slug") WHERE "project"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "request_log_created_idx" ON "request_log" USING btree ("created_at") INCLUDE ("team_id","project_id","token_id","model","provider","status","context_tier","cost_usd","input_tokens","output_tokens");--> statement-breakpoint
CREATE INDEX "request_log_team_created_idx" ON "request_log" USING btree ("team_id","created_at");--> statement-breakpoint
CREATE INDEX "request_log_project_created_idx" ON "request_log" USING btree ("project_id","created_at");--> statement-breakpoint
CREATE INDEX "request_log_token_created_idx" ON "request_log" USING btree ("token_id","created_at");--> statement-breakpoint
CREATE INDEX "request_log_unpriced_idx" ON "request_log" USING btree ("model") WHERE "request_log"."cost_usd" is null and "request_log"."input_tokens" is not null;--> statement-breakpoint
CREATE INDEX "response_cache_expires_idx" ON "response_cache" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "role_binding_scope_uidx" ON "role_binding" USING btree ("user_id","scope_type",coalesce("team_id", "project_id", '00000000-0000-0000-0000-000000000000'::uuid));--> statement-breakpoint
CREATE UNIQUE INDEX "team_slug_uidx" ON "team" USING btree ("slug") WHERE "team"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "token_project_idx" ON "token" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "account_userId_idx" ON "account" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "session_userId_idx" ON "session" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "verification_identifier_idx" ON "verification" USING btree ("identifier");--> statement-breakpoint
-- Hand-written from here on: drizzle cannot express INCLUDE lists (see
-- request_log_created_idx above), functions or triggers.
--
-- Tells every gateway replica to reload its configuration snapshot.
CREATE FUNCTION uprox_notify_config() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	PERFORM pg_notify('uprox_config', TG_TABLE_NAME);
	RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "settings_notify_config" AFTER INSERT OR DELETE OR UPDATE ON "settings" FOR EACH STATEMENT EXECUTE FUNCTION uprox_notify_config();
--> statement-breakpoint
CREATE TRIGGER "team_notify_config" AFTER INSERT OR DELETE OR UPDATE ON "team" FOR EACH STATEMENT EXECUTE FUNCTION uprox_notify_config();
--> statement-breakpoint
CREATE TRIGGER "project_notify_config" AFTER INSERT OR DELETE OR UPDATE ON "project" FOR EACH STATEMENT EXECUTE FUNCTION uprox_notify_config();
--> statement-breakpoint
-- The column list leaves out last_used_at, which the gateway itself writes.
CREATE TRIGGER "token_notify_config" AFTER INSERT OR DELETE OR UPDATE OF project_id, name, environment, hashed_token, endpoints, allowed_connections, allowed_models, daily_budget_usd, monthly_budget_usd, requests_per_minute, cache_ttl_seconds, expires_at, revoked_at ON "token" FOR EACH STATEMENT EXECUTE FUNCTION uprox_notify_config();
--> statement-breakpoint
CREATE TRIGGER "provider_connection_notify_config" AFTER INSERT OR DELETE OR UPDATE ON "provider_connection" FOR EACH STATEMENT EXECUTE FUNCTION uprox_notify_config();
--> statement-breakpoint
CREATE TRIGGER "model_alias_notify_config" AFTER INSERT OR DELETE OR UPDATE ON "model_alias" FOR EACH STATEMENT EXECUTE FUNCTION uprox_notify_config();
--> statement-breakpoint
CREATE TRIGGER "model_price_notify_config" AFTER INSERT OR DELETE OR UPDATE ON "model_price" FOR EACH STATEMENT EXECUTE FUNCTION uprox_notify_config();
