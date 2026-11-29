CREATE TABLE "suite_cases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"app_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"retired_at_commit" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "suite_cases_app_number" UNIQUE("app_id","number")
);
--> statement-breakpoint
ALTER TABLE "suite_tests" ADD COLUMN "case_id" uuid;--> statement-breakpoint
ALTER TABLE "suite_tests" ADD COLUMN "version" integer;--> statement-breakpoint
ALTER TABLE "test_cases" ADD COLUMN "suite_case_id" uuid;--> statement-breakpoint
WITH RECURSIVE "chain" AS (
	SELECT "id", "id" AS "root_id" FROM "suite_tests" WHERE "supersedes_id" IS NULL
	UNION ALL
	SELECT "t"."id", "c"."root_id" FROM "suite_tests" "t" JOIN "chain" "c" ON "t"."supersedes_id" = "c"."id"
)
UPDATE "suite_tests" SET "case_id" = "chain"."root_id" FROM "chain" WHERE "suite_tests"."id" = "chain"."id";--> statement-breakpoint
UPDATE "suite_tests" SET "case_id" = "id" WHERE "case_id" IS NULL;--> statement-breakpoint
INSERT INTO "suite_cases" ("id", "app_id", "number", "retired_at_commit", "created_at")
SELECT "root"."id", "root"."app_id",
	row_number() OVER (PARTITION BY "root"."app_id" ORDER BY "root"."created_at", "root"."id"),
	(SELECT "t"."retired_at_commit" FROM "suite_tests" "t" WHERE "t"."case_id" = "root"."id" ORDER BY "t"."created_at" DESC LIMIT 1),
	"root"."created_at"
FROM "suite_tests" "root" WHERE "root"."id" = "root"."case_id";--> statement-breakpoint
UPDATE "suite_tests" SET "version" = "v"."n" FROM (SELECT "id", row_number() OVER (PARTITION BY "case_id" ORDER BY "created_at", "id") AS "n" FROM "suite_tests") "v" WHERE "suite_tests"."id" = "v"."id";--> statement-breakpoint
UPDATE "test_cases" SET "suite_case_id" = "s"."case_id" FROM "suite_tests" "s" WHERE "test_cases"."suite_test_id" = "s"."id";--> statement-breakpoint
UPDATE "test_cases" SET "suite_case_id" = "s"."case_id", "suite_test_id" = "s"."id" FROM "suite_tests" "s" WHERE "s"."source_case_id" = "test_cases"."id";--> statement-breakpoint
ALTER TABLE "suite_tests" ALTER COLUMN "case_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "suite_tests" ALTER COLUMN "version" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "suite_cases" ADD CONSTRAINT "suite_cases_app_id_apps_id_fk" FOREIGN KEY ("app_id") REFERENCES "public"."apps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suite_tests" ADD CONSTRAINT "suite_tests_case_id_suite_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."suite_cases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_cases" ADD CONSTRAINT "test_cases_suite_case_id_suite_cases_id_fk" FOREIGN KEY ("suite_case_id") REFERENCES "public"."suite_cases"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suite_tests" ADD CONSTRAINT "suite_tests_case_version" UNIQUE("case_id","version");