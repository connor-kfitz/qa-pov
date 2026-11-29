ALTER TABLE "suite_tests" DROP CONSTRAINT "suite_tests_supersedes_id_suite_tests_id_fk";
--> statement-breakpoint
ALTER TABLE "suite_tests" DROP COLUMN "supersedes_id";--> statement-breakpoint
ALTER TABLE "suite_tests" DROP COLUMN "retired_at_commit";