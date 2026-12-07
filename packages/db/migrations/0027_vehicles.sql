CREATE TABLE `vehicle` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`plate` text DEFAULT '' NOT NULL,
	`model` text DEFAULT '' NOT NULL,
	`fuel` text DEFAULT 'petrol' NOT NULL,
	`mode` text DEFAULT 'private' NOT NULL,
	`logbook_start` text,
	`logbook_start_km` integer,
	`notes` text DEFAULT '' NOT NULL,
	`archived` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `vehicle_user_idx` ON `vehicle` (`user_id`);--> statement-breakpoint
CREATE TABLE `vehicle_cost` (
	`id` text PRIMARY KEY NOT NULL,
	`vehicle_id` text NOT NULL,
	`date` text NOT NULL,
	`kind` text NOT NULL,
	`amount` integer NOT NULL,
	`km` integer,
	`quantity` real,
	`full_tank` integer DEFAULT true NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`vehicle_id`) REFERENCES `vehicle`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `vehicle_cost_vehicle_idx` ON `vehicle_cost` (`vehicle_id`,`date`);--> statement-breakpoint
CREATE TABLE `vehicle_reading` (
	`id` text PRIMARY KEY NOT NULL,
	`vehicle_id` text NOT NULL,
	`date` text NOT NULL,
	`km` integer NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`vehicle_id`) REFERENCES `vehicle`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `vehicle_reading_vehicle_idx` ON `vehicle_reading` (`vehicle_id`,`date`);--> statement-breakpoint
CREATE TABLE `vehicle_reminder` (
	`id` text PRIMARY KEY NOT NULL,
	`vehicle_id` text NOT NULL,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`due_date` text,
	`due_km` integer,
	`interval_months` integer,
	`interval_km` integer,
	`notes` text DEFAULT '' NOT NULL,
	`done_at` text,
	`done_km` integer,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`vehicle_id`) REFERENCES `vehicle`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `vehicle_reminder_vehicle_idx` ON `vehicle_reminder` (`vehicle_id`);--> statement-breakpoint
CREATE TABLE `vehicle_trip` (
	`id` text PRIMARY KEY NOT NULL,
	`vehicle_id` text NOT NULL,
	`date` text NOT NULL,
	`start_km` integer NOT NULL,
	`end_km` integer NOT NULL,
	`kind` text NOT NULL,
	`destination` text DEFAULT '' NOT NULL,
	`purpose` text DEFAULT '' NOT NULL,
	`partner` text DEFAULT '' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`cancelled_at` integer,
	`cancel_reason` text,
	FOREIGN KEY (`vehicle_id`) REFERENCES `vehicle`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `vehicle_trip_vehicle_idx` ON `vehicle_trip` (`vehicle_id`,`start_km`);--> statement-breakpoint
CREATE TABLE `vehicle_trip_revision` (
	`id` text PRIMARY KEY NOT NULL,
	`trip_id` text NOT NULL,
	`changed_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`reason` text NOT NULL,
	`before` text NOT NULL,
	FOREIGN KEY (`trip_id`) REFERENCES `vehicle_trip`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `vehicle_trip_revision_trip_idx` ON `vehicle_trip_revision` (`trip_id`);