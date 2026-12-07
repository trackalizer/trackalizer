CREATE TABLE `budget_limit` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text,
	`category_id` text NOT NULL,
	`from_month` text NOT NULL,
	`amount` integer,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`category_id`) REFERENCES `budget_category`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `budget_limit_category_idx` ON `budget_limit` (`category_id`,`from_month`);--> statement-breakpoint
CREATE INDEX `budget_limit_user_idx` ON `budget_limit` (`user_id`);