-- Rename the domain model: service -> project, policy -> template.
-- Pure rename: rows, limits and budgets are unchanged. Gateway audit rows
-- (action 'gateway.%') and legacy 'policy.deny' gateway denials are left alone.

ALTER TABLE "service" RENAME TO "project";--> statement-breakpoint
ALTER TABLE "policy" RENAME TO "template";--> statement-breakpoint
ALTER TABLE "project" RENAME CONSTRAINT "service_pkey" TO "project_pkey";--> statement-breakpoint
ALTER TABLE "template" RENAME CONSTRAINT "policy_pkey" TO "template_pkey";--> statement-breakpoint
ALTER TABLE "project" RENAME COLUMN "policy_id" TO "template_id";--> statement-breakpoint
ALTER TABLE "project" RENAME CONSTRAINT "service_policy_id_policy_id_fk" TO "project_template_id_template_id_fk";--> statement-breakpoint
ALTER TABLE "project" RENAME CONSTRAINT "service_provider_secret_id_provider_secret_id_fk" TO "project_provider_secret_id_provider_secret_id_fk";--> statement-breakpoint
ALTER TABLE "machine_token" RENAME COLUMN "service_id" TO "project_id";--> statement-breakpoint
ALTER TABLE "machine_token" RENAME COLUMN "policy_id" TO "template_id";--> statement-breakpoint
ALTER TABLE "machine_token" RENAME CONSTRAINT "machine_token_service_id_service_id_fk" TO "machine_token_project_id_project_id_fk";--> statement-breakpoint
ALTER TABLE "machine_token" RENAME CONSTRAINT "machine_token_policy_id_policy_id_fk" TO "machine_token_template_id_template_id_fk";--> statement-breakpoint
ALTER INDEX "machine_token_service_idx" RENAME TO "machine_token_project_idx";--> statement-breakpoint
ALTER TABLE "audit_log" RENAME COLUMN "service_id" TO "project_id";--> statement-breakpoint
ALTER TABLE "audit_log" RENAME CONSTRAINT "audit_log_service_id_service_id_fk" TO "audit_log_project_id_project_id_fk";--> statement-breakpoint
ALTER INDEX "audit_log_service_created_idx" RENAME TO "audit_log_project_created_idx";--> statement-breakpoint
UPDATE "budget_alert_state" SET "scope" = 'project' WHERE "scope" = 'service';--> statement-breakpoint
ALTER TABLE "budget_alert_state" ALTER COLUMN "scope" SET DEFAULT 'project';--> statement-breakpoint
UPDATE "audit_log" SET "action" = 'project.' || substr("action", length('service.') + 1) WHERE "action" LIKE 'service.%';--> statement-breakpoint
UPDATE "audit_log" SET "action" = 'template.' || substr("action", length('policy.') + 1) WHERE "action" LIKE 'policy.%' AND "action" <> 'policy.deny';
