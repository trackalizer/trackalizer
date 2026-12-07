CREATE TABLE `portfolio_exemption` (
	`portfolio_id` text NOT NULL,
	`year` integer NOT NULL,
	`amount` integer DEFAULT 0 NOT NULL,
	`used` integer,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`portfolio_id`) REFERENCES `portfolio`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `portfolio_exemption_portfolio_year_idx` ON `portfolio_exemption` (`portfolio_id`,`year`);--> statement-breakpoint
CREATE TABLE `portfolio_tax_year` (
	`user_id` text NOT NULL,
	`year` integer NOT NULL,
	`allowance` integer,
	`base_rate` integer,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `portfolio_tax_year_user_year_idx` ON `portfolio_tax_year` (`user_id`,`year`);--> statement-breakpoint
CREATE TABLE `security_category` (
	`user_id` text NOT NULL,
	`isin` text NOT NULL,
	`category` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `security_category_user_isin_idx` ON `security_category` (`user_id`,`isin`);