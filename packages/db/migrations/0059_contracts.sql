CREATE TABLE `contract` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`provider` text DEFAULT '' NOT NULL,
	`kind` text DEFAULT 'other' NOT NULL,
	`category_id` text,
	`account_id` text,
	`amount` integer NOT NULL,
	`interval` integer DEFAULT 1 NOT NULL,
	`start_date` text,
	`end_date` text,
	`min_term_until` text,
	`notice_months` integer,
	`notice_to` text DEFAULT 'term' NOT NULL,
	`auto_renew_months` integer,
	`contract_number` text DEFAULT '' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`mandate_ref` text DEFAULT '' NOT NULL,
	`creditor_id` text DEFAULT '' NOT NULL,
	`counterparty_iban` text DEFAULT '' NOT NULL,
	`counterparty_text` text DEFAULT '' NOT NULL,
	`purpose_text` text DEFAULT '' NOT NULL,
	`amount_min` integer,
	`amount_max` integer,
	`archived` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`category_id`) REFERENCES `budget_category`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`account_id`) REFERENCES `budget_account`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `contract_user_idx` ON `contract` (`user_id`);--> statement-breakpoint
CREATE TABLE `contract_dismissed` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`key` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `contract_dismissed_user_key_idx` ON `contract_dismissed` (`user_id`,`key`);--> statement-breakpoint
CREATE TABLE `contract_price` (
	`id` text PRIMARY KEY NOT NULL,
	`contract_id` text NOT NULL,
	`from_date` text NOT NULL,
	`amount` integer NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`contract_id`) REFERENCES `contract`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `contract_price_contract_idx` ON `contract_price` (`contract_id`);--> statement-breakpoint
ALTER TABLE `budget_booking` ADD `contract_id` text REFERENCES contract(id) ON UPDATE no action ON DELETE set null;--> statement-breakpoint
ALTER TABLE `budget_booking` ADD `contract_source` text;--> statement-breakpoint
CREATE INDEX `budget_booking_contract_idx` ON `budget_booking` (`contract_id`);