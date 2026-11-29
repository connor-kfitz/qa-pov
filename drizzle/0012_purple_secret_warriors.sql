CREATE TYPE "public"."test_scope" AS ENUM('both', 'ui', 'api');--> statement-breakpoint
CREATE TYPE "public"."test_type" AS ENUM('ui', 'api');--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "test_scope" "test_scope" DEFAULT 'both' NOT NULL;--> statement-breakpoint
ALTER TABLE "suite_tests" ADD COLUMN "type" "test_type" DEFAULT 'ui' NOT NULL;--> statement-breakpoint
ALTER TABLE "test_cases" ADD COLUMN "type" "test_type" DEFAULT 'ui' NOT NULL;--> statement-breakpoint
UPDATE "runs" SET "test_scope" = 'ui';