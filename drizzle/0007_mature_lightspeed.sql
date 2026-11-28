ALTER TYPE "public"."run_status" ADD VALUE 'paused' BEFORE 'done';--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "pause_before" jsonb DEFAULT '[]'::jsonb NOT NULL;