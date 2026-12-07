CREATE TABLE `dish` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `dish_user_idx` ON `dish` (`user_id`);--> statement-breakpoint
CREATE TABLE `dish_item` (
	`id` text PRIMARY KEY NOT NULL,
	`dish_id` text NOT NULL,
	`position` integer NOT NULL,
	`kind` text NOT NULL,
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
	FOREIGN KEY (`dish_id`) REFERENCES `dish`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`food_id`) REFERENCES `food`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `dish_item_dish_idx` ON `dish_item` (`dish_id`);