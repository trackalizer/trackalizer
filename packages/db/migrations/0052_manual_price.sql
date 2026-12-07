CREATE TABLE `manual_price` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`food_id` text,
	`product_id` text,
	`date` text NOT NULL,
	`price` integer NOT NULL,
	`packs` real,
	`amount` real,
	`note` text,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`food_id`) REFERENCES `food`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`product_id`) REFERENCES `product`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `manual_price_food_idx` ON `manual_price` (`food_id`);--> statement-breakpoint
CREATE INDEX `manual_price_product_idx` ON `manual_price` (`product_id`);--> statement-breakpoint
CREATE INDEX `manual_price_user_idx` ON `manual_price` (`user_id`);