CREATE TABLE `security_dividend` (
	`id` text PRIMARY KEY NOT NULL,
	`isin` text NOT NULL,
	`ex_date` text NOT NULL,
	`pay_date` text NOT NULL,
	`amount` integer NOT NULL,
	`currency` text NOT NULL,
	`amount_eur` integer,
	`special` integer DEFAULT false NOT NULL,
	`source` text DEFAULT 'divvydiary' NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `security_dividend_isin_idx` ON `security_dividend` (`isin`,`pay_date`);