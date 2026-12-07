CREATE TABLE `portfolio` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`broker` text DEFAULT 'other' NOT NULL,
	`cash_account_id` text,
	`position` integer DEFAULT 0 NOT NULL,
	`archived` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`cash_account_id`) REFERENCES `budget_account`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `portfolio_user_idx` ON `portfolio` (`user_id`);--> statement-breakpoint
CREATE TABLE `portfolio_import` (
	`id` text PRIMARY KEY NOT NULL,
	`portfolio_id` text NOT NULL,
	`file_name` text DEFAULT '' NOT NULL,
	`format` text NOT NULL,
	`added` integer DEFAULT 0 NOT NULL,
	`skipped` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`portfolio_id`) REFERENCES `portfolio`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `portfolio_import_portfolio_idx` ON `portfolio_import` (`portfolio_id`);--> statement-breakpoint
CREATE TABLE `portfolio_tx` (
	`id` text PRIMARY KEY NOT NULL,
	`portfolio_id` text NOT NULL,
	`date` text NOT NULL,
	`type` text NOT NULL,
	`isin` text,
	`name` text DEFAULT '' NOT NULL,
	`shares` integer DEFAULT 0 NOT NULL,
	`price` integer,
	`amount` integer DEFAULT 0 NOT NULL,
	`fee` integer DEFAULT 0 NOT NULL,
	`tax` integer DEFAULT 0 NOT NULL,
	`currency` text DEFAULT 'EUR' NOT NULL,
	`booking_id` text,
	`import_id` text,
	`import_key` text,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`portfolio_id`) REFERENCES `portfolio`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`booking_id`) REFERENCES `budget_booking`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`import_id`) REFERENCES `portfolio_import`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `portfolio_tx_portfolio_date_idx` ON `portfolio_tx` (`portfolio_id`,`date`);--> statement-breakpoint
CREATE UNIQUE INDEX `portfolio_tx_import_key_idx` ON `portfolio_tx` (`portfolio_id`,`import_key`);--> statement-breakpoint
CREATE TABLE `security_price` (
	`isin` text NOT NULL,
	`date` text NOT NULL,
	`price` integer NOT NULL,
	`source` text DEFAULT 'manual' NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `security_price_day_idx` ON `security_price` (`isin`,`date`);