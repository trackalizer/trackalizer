CREATE TABLE `portfolio_statement` (
	`id` text PRIMARY KEY NOT NULL,
	`portfolio_id` text NOT NULL,
	`document_id` integer NOT NULL,
	`kind` text NOT NULL,
	`number` text NOT NULL,
	`date` text NOT NULL,
	`isin` text NOT NULL,
	`shares` integer DEFAULT 0 NOT NULL,
	`gross` integer NOT NULL,
	`taxable` integer DEFAULT 0 NOT NULL,
	`allowance_used` integer DEFAULT 0 NOT NULL,
	`tax_base` integer DEFAULT 0 NOT NULL,
	`tax` integer DEFAULT 0 NOT NULL,
	`net` integer DEFAULT 0 NOT NULL,
	`pot_year` integer,
	`allowance_left` integer,
	`taxed_ytd` integer,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`portfolio_id`) REFERENCES `portfolio`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `portfolio_statement_document_idx` ON `portfolio_statement` (`portfolio_id`,`document_id`);--> statement-breakpoint
CREATE INDEX `portfolio_statement_portfolio_date_idx` ON `portfolio_statement` (`portfolio_id`,`date`);