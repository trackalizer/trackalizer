CREATE TABLE `product` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`brand` text,
	`unit` text DEFAULT 'pcs' NOT NULL,
	`package_amount` real,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `product_user_idx` ON `product` (`user_id`);--> statement-breakpoint
CREATE TABLE `receipt` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`shop_name` text DEFAULT '' NOT NULL,
	`shop_id` text,
	`date` text NOT NULL,
	`time` text,
	`total` integer NOT NULL,
	`done_at` integer,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`shop_id`) REFERENCES `shop`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `receipt_user_idx` ON `receipt` (`user_id`,`date`);--> statement-breakpoint
CREATE TABLE `receipt_alias` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`shop_key` text NOT NULL,
	`text_key` text NOT NULL,
	`state` text NOT NULL,
	`food_id` text,
	`product_id` text,
	`updated_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`food_id`) REFERENCES `food`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`product_id`) REFERENCES `product`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `receipt_alias_key_idx` ON `receipt_alias` (`user_id`,`shop_key`,`text_key`);--> statement-breakpoint
CREATE TABLE `receipt_line` (
	`id` text PRIMARY KEY NOT NULL,
	`receipt_id` text NOT NULL,
	`position` integer NOT NULL,
	`text` text NOT NULL,
	`name` text DEFAULT '' NOT NULL,
	`quantity` real DEFAULT 1 NOT NULL,
	`weighed` integer DEFAULT false NOT NULL,
	`price` integer NOT NULL,
	`deposit` integer DEFAULT 0 NOT NULL,
	`state` text DEFAULT 'open' NOT NULL,
	`food_id` text,
	`product_id` text,
	`ledger_id` text,
	`shopping_item_id` text,
	FOREIGN KEY (`receipt_id`) REFERENCES `receipt`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`food_id`) REFERENCES `food`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`product_id`) REFERENCES `product`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`ledger_id`) REFERENCES `ledger`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`shopping_item_id`) REFERENCES `shopping_item`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `receipt_line_receipt_idx` ON `receipt_line` (`receipt_id`,`position`);--> statement-breakpoint
CREATE INDEX `receipt_line_food_idx` ON `receipt_line` (`food_id`);--> statement-breakpoint
CREATE INDEX `receipt_line_product_idx` ON `receipt_line` (`product_id`);--> statement-breakpoint
ALTER TABLE `food` ADD `package_amount` real;