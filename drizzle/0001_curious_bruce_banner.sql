CREATE TABLE "providers" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_uid" text NOT NULL,
	"label" text NOT NULL,
	"base_url" text NOT NULL,
	"provider_type" text DEFAULT 'openai' NOT NULL,
	"encrypted_api_key" text NOT NULL,
	"iv" text NOT NULL,
	"auth_tag" text NOT NULL,
	"encrypted_code" text,
	"code_iv" text,
	"code_auth_tag" text,
	"code_packages_json" text,
	"models_json" text NOT NULL,
	"allow_wildcard" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'healthy' NOT NULL,
	"health_score" double precision DEFAULT 100 NOT NULL,
	"avg_latency_ms" integer DEFAULT 250 NOT NULL,
	"total_requests" integer DEFAULT 0 NOT NULL,
	"failed_requests" integer DEFAULT 0 NOT NULL,
	"consecutive_failures" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"last_checked_at" bigint,
	"last_used_at" bigint,
	"cooldown_until" bigint,
	"rate_limit_count" integer,
	"rate_limit_unit" text,
	"tos_accepted_version" text DEFAULT '' NOT NULL,
	"tos_accepted_at" bigint,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "request_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"requested_model" text NOT NULL,
	"resolved_model" text NOT NULL,
	"provider_id" text,
	"status_code" integer NOT NULL,
	"latency_ms" integer NOT NULL,
	"streaming" boolean DEFAULT false NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"uid" text NOT NULL,
	"email" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "users_uid_unique" UNIQUE("uid")
);
--> statement-breakpoint
ALTER TABLE "providers" ADD CONSTRAINT "providers_owner_uid_users_uid_fk" FOREIGN KEY ("owner_uid") REFERENCES "public"."users"("uid") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_providers_owner" ON "providers" USING btree ("owner_uid");--> statement-breakpoint
CREATE INDEX "idx_providers_status" ON "providers" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_logs_created" ON "request_logs" USING btree ("created_at");