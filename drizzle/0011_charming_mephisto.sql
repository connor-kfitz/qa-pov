ALTER TABLE "runs" ADD COLUMN "criteria_input" text;--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "requirements" jsonb;--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "criteria" jsonb;