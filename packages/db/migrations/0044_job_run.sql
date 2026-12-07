CREATE TABLE `job_run` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`job` text NOT NULL,
	`started_at` integer NOT NULL,
	`duration_ms` integer NOT NULL,
	`outcome` text NOT NULL,
	`message` text DEFAULT '' NOT NULL,
	`details` text
);
--> statement-breakpoint
CREATE INDEX `job_run_started_idx` ON `job_run` (`started_at`);--> statement-breakpoint
CREATE INDEX `job_run_job_started_idx` ON `job_run` (`job`,`started_at`);