CREATE TABLE `food` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text,
	`source` text NOT NULL,
	`external_id` text,
	`name` text NOT NULL,
	`brand` text,
	`barcode` text,
	`unit` text DEFAULT 'g' NOT NULL,
	`energy_kcal` real,
	`fat` real,
	`saturated_fat` real,
	`carbs` real,
	`sugar` real,
	`fiber` real,
	`protein` real,
	`salt` real,
	`servings` text DEFAULT '[]' NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `food_source_external_idx` ON `food` (`source`,`external_id`);--> statement-breakpoint
CREATE INDEX `food_barcode_idx` ON `food` (`barcode`);--> statement-breakpoint
CREATE INDEX `food_user_idx` ON `food` (`user_id`);--> statement-breakpoint
CREATE TABLE `food_entry` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`date` text NOT NULL,
	`meal` text NOT NULL,
	`food_id` text,
	`name` text NOT NULL,
	`brand` text,
	`amount` real NOT NULL,
	`unit` text NOT NULL,
	`serving_label` text,
	`serving_count` real,
	`energy_kcal` real,
	`fat` real,
	`saturated_fat` real,
	`carbs` real,
	`sugar` real,
	`fiber` real,
	`protein` real,
	`salt` real,
	`source_id` text,
	`external_id` text,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`food_id`) REFERENCES `food`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`source_id`) REFERENCES `data_source`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `food_entry_user_date_idx` ON `food_entry` (`user_id`,`date`);--> statement-breakpoint
CREATE INDEX `food_entry_food_idx` ON `food_entry` (`food_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `food_entry_source_external_idx` ON `food_entry` (`source_id`,`external_id`);