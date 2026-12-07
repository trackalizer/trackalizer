CREATE TABLE `exercise` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`source_id` text,
	`external_id` text,
	`start_time` integer NOT NULL,
	`utc_offset` integer DEFAULT 0 NOT NULL,
	`duration_sec` integer NOT NULL,
	`sport` text NOT NULL,
	`detailed_sport` text,
	`kcal` real,
	`heart_rate_avg` integer,
	`heart_rate_max` integer,
	`distance` real,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_id`) REFERENCES `data_source`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `exercise_user_time_idx` ON `exercise` (`user_id`,`start_time`);--> statement-breakpoint
CREATE UNIQUE INDEX `exercise_source_external_idx` ON `exercise` (`source_id`,`external_id`);