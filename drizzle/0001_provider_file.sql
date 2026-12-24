CREATE TABLE "provider_file" (
	"connection_id" uuid NOT NULL,
	"file_id" text NOT NULL,
	"project_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "provider_file_connection_id_file_id_pk" PRIMARY KEY("connection_id","file_id")
);
--> statement-breakpoint
ALTER TABLE "provider_file" ADD CONSTRAINT "provider_file_connection_id_provider_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."provider_connection"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_file" ADD CONSTRAINT "provider_file_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "provider_file_project_idx" ON "provider_file" USING btree ("project_id");