ALTER TYPE "public"."scenario" ADD VALUE IF NOT EXISTS 'smoke';--> statement-breakpoint
CREATE TABLE "suite_tests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"app_id" uuid NOT NULL,
	"title" text NOT NULL,
	"role" text NOT NULL,
	"kind" "case_kind" NOT NULL,
	"steps" jsonb NOT NULL,
	"expected" text NOT NULL,
	"spec" text NOT NULL,
	"mutates" boolean NOT NULL,
	"source_commit" text NOT NULL,
	"source_run_id" uuid,
	"source_case_id" uuid,
	"supersedes_id" uuid,
	"retired_at_commit" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "target_url" text;--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "head_commit" text;--> statement-breakpoint
ALTER TABLE "test_cases" ADD COLUMN "mutates" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "test_cases" ADD COLUMN "suite_test_id" uuid;--> statement-breakpoint
ALTER TABLE "suite_tests" ADD CONSTRAINT "suite_tests_app_id_apps_id_fk" FOREIGN KEY ("app_id") REFERENCES "public"."apps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suite_tests" ADD CONSTRAINT "suite_tests_source_run_id_runs_id_fk" FOREIGN KEY ("source_run_id") REFERENCES "public"."runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suite_tests" ADD CONSTRAINT "suite_tests_source_case_id_test_cases_id_fk" FOREIGN KEY ("source_case_id") REFERENCES "public"."test_cases"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suite_tests" ADD CONSTRAINT "suite_tests_supersedes_id_suite_tests_id_fk" FOREIGN KEY ("supersedes_id") REFERENCES "public"."suite_tests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_cases" ADD CONSTRAINT "test_cases_suite_test_id_suite_tests_id_fk" FOREIGN KEY ("suite_test_id") REFERENCES "public"."suite_tests"("id") ON DELETE set null ON UPDATE no action;