ALTER TABLE `portfolio_statement` ADD `new_isin` text;--> statement-breakpoint
ALTER TABLE `portfolio_statement` ADD `new_shares` integer DEFAULT 0 NOT NULL;