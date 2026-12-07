CREATE TABLE `budget_account` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`kind` text DEFAULT 'giro' NOT NULL,
	`iban` text,
	`opening_balance` integer DEFAULT 0 NOT NULL,
	`csv_format` text,
	`csv_mapping` text,
	`position` integer DEFAULT 0 NOT NULL,
	`archived` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `budget_account_user_idx` ON `budget_account` (`user_id`);--> statement-breakpoint
CREATE TABLE `budget_booking` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`date` text NOT NULL,
	`amount` integer NOT NULL,
	`counterparty` text DEFAULT '' NOT NULL,
	`counterparty_iban` text,
	`purpose` text DEFAULT '' NOT NULL,
	`category_id` text,
	`category_source` text,
	`rule_id` text,
	`transfer` integer DEFAULT false NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`import_id` text,
	`import_key` text,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `budget_account`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`category_id`) REFERENCES `budget_category`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`rule_id`) REFERENCES `budget_rule`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`import_id`) REFERENCES `budget_import`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `budget_booking_account_date_idx` ON `budget_booking` (`account_id`,`date`);--> statement-breakpoint
CREATE INDEX `budget_booking_category_idx` ON `budget_booking` (`category_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `budget_booking_import_key_idx` ON `budget_booking` (`account_id`,`import_key`);--> statement-breakpoint
CREATE TABLE `budget_category` (
	`id` text PRIMARY KEY NOT NULL,
	`parent_id` text,
	`name` text,
	`preset` text,
	`position` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`parent_id`) REFERENCES `budget_category`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `budget_category_parent_idx` ON `budget_category` (`parent_id`);--> statement-breakpoint
CREATE TABLE `budget_import` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`file_name` text DEFAULT '' NOT NULL,
	`format` text NOT NULL,
	`added` integer DEFAULT 0 NOT NULL,
	`skipped` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `budget_account`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `budget_import_account_idx` ON `budget_import` (`account_id`);--> statement-breakpoint
CREATE TABLE `budget_rule` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`field` text DEFAULT 'any' NOT NULL,
	`text` text NOT NULL,
	`direction` text DEFAULT 'any' NOT NULL,
	`account_id` text,
	`category_id` text,
	`transfer` integer DEFAULT false NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`account_id`) REFERENCES `budget_account`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`category_id`) REFERENCES `budget_category`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `budget_rule_user_idx` ON `budget_rule` (`user_id`);--> statement-breakpoint
CREATE TABLE `budget_split` (
	`id` text PRIMARY KEY NOT NULL,
	`booking_id` text NOT NULL,
	`category_id` text,
	`amount` integer NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`booking_id`) REFERENCES `budget_booking`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`category_id`) REFERENCES `budget_category`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `budget_split_booking_idx` ON `budget_split` (`booking_id`);--> statement-breakpoint
CREATE INDEX `budget_split_category_idx` ON `budget_split` (`category_id`);--> statement-breakpoint
INSERT INTO `budget_category` (`id`, `parent_id`, `name`, `preset`, `position`) VALUES ('preset-housing', NULL, NULL, 'housing', 0);--> statement-breakpoint
INSERT INTO `budget_category` (`id`, `parent_id`, `name`, `preset`, `position`) VALUES ('preset-rent', 'preset-housing', NULL, 'rent', 0);--> statement-breakpoint
INSERT INTO `budget_category` (`id`, `parent_id`, `name`, `preset`, `position`) VALUES ('preset-utilities', 'preset-housing', NULL, 'utilities', 1);--> statement-breakpoint
INSERT INTO `budget_category` (`id`, `parent_id`, `name`, `preset`, `position`) VALUES ('preset-internet_phone', 'preset-housing', NULL, 'internet_phone', 2);--> statement-breakpoint
INSERT INTO `budget_category` (`id`, `parent_id`, `name`, `preset`, `position`) VALUES ('preset-household', 'preset-housing', NULL, 'household', 3);--> statement-breakpoint
INSERT INTO `budget_category` (`id`, `parent_id`, `name`, `preset`, `position`) VALUES ('preset-household_help', 'preset-housing', NULL, 'household_help', 4);--> statement-breakpoint
INSERT INTO `budget_category` (`id`, `parent_id`, `name`, `preset`, `position`) VALUES ('preset-food', NULL, NULL, 'food', 1);--> statement-breakpoint
INSERT INTO `budget_category` (`id`, `parent_id`, `name`, `preset`, `position`) VALUES ('preset-groceries', 'preset-food', NULL, 'groceries', 0);--> statement-breakpoint
INSERT INTO `budget_category` (`id`, `parent_id`, `name`, `preset`, `position`) VALUES ('preset-restaurants', 'preset-food', NULL, 'restaurants', 1);--> statement-breakpoint
INSERT INTO `budget_category` (`id`, `parent_id`, `name`, `preset`, `position`) VALUES ('preset-mobility', NULL, NULL, 'mobility', 2);--> statement-breakpoint
INSERT INTO `budget_category` (`id`, `parent_id`, `name`, `preset`, `position`) VALUES ('preset-fuel', 'preset-mobility', NULL, 'fuel', 0);--> statement-breakpoint
INSERT INTO `budget_category` (`id`, `parent_id`, `name`, `preset`, `position`) VALUES ('preset-car', 'preset-mobility', NULL, 'car', 1);--> statement-breakpoint
INSERT INTO `budget_category` (`id`, `parent_id`, `name`, `preset`, `position`) VALUES ('preset-public_transport', 'preset-mobility', NULL, 'public_transport', 2);--> statement-breakpoint
INSERT INTO `budget_category` (`id`, `parent_id`, `name`, `preset`, `position`) VALUES ('preset-health', NULL, NULL, 'health', 3);--> statement-breakpoint
INSERT INTO `budget_category` (`id`, `parent_id`, `name`, `preset`, `position`) VALUES ('preset-pharmacy', 'preset-health', NULL, 'pharmacy', 0);--> statement-breakpoint
INSERT INTO `budget_category` (`id`, `parent_id`, `name`, `preset`, `position`) VALUES ('preset-drugstore', 'preset-health', NULL, 'drugstore', 1);--> statement-breakpoint
INSERT INTO `budget_category` (`id`, `parent_id`, `name`, `preset`, `position`) VALUES ('preset-shopping', NULL, NULL, 'shopping', 4);--> statement-breakpoint
INSERT INTO `budget_category` (`id`, `parent_id`, `name`, `preset`, `position`) VALUES ('preset-clothing', 'preset-shopping', NULL, 'clothing', 0);--> statement-breakpoint
INSERT INTO `budget_category` (`id`, `parent_id`, `name`, `preset`, `position`) VALUES ('preset-electronics', 'preset-shopping', NULL, 'electronics', 1);--> statement-breakpoint
INSERT INTO `budget_category` (`id`, `parent_id`, `name`, `preset`, `position`) VALUES ('preset-other_shopping', 'preset-shopping', NULL, 'other_shopping', 2);--> statement-breakpoint
INSERT INTO `budget_category` (`id`, `parent_id`, `name`, `preset`, `position`) VALUES ('preset-leisure', NULL, NULL, 'leisure', 5);--> statement-breakpoint
INSERT INTO `budget_category` (`id`, `parent_id`, `name`, `preset`, `position`) VALUES ('preset-hobbies', 'preset-leisure', NULL, 'hobbies', 0);--> statement-breakpoint
INSERT INTO `budget_category` (`id`, `parent_id`, `name`, `preset`, `position`) VALUES ('preset-travel', 'preset-leisure', NULL, 'travel', 1);--> statement-breakpoint
INSERT INTO `budget_category` (`id`, `parent_id`, `name`, `preset`, `position`) VALUES ('preset-subscriptions', 'preset-leisure', NULL, 'subscriptions', 2);--> statement-breakpoint
INSERT INTO `budget_category` (`id`, `parent_id`, `name`, `preset`, `position`) VALUES ('preset-sports', 'preset-leisure', NULL, 'sports', 3);--> statement-breakpoint
INSERT INTO `budget_category` (`id`, `parent_id`, `name`, `preset`, `position`) VALUES ('preset-insurance', NULL, NULL, 'insurance', 6);--> statement-breakpoint
INSERT INTO `budget_category` (`id`, `parent_id`, `name`, `preset`, `position`) VALUES ('preset-finance', NULL, NULL, 'finance', 7);--> statement-breakpoint
INSERT INTO `budget_category` (`id`, `parent_id`, `name`, `preset`, `position`) VALUES ('preset-fees', 'preset-finance', NULL, 'fees', 0);--> statement-breakpoint
INSERT INTO `budget_category` (`id`, `parent_id`, `name`, `preset`, `position`) VALUES ('preset-taxes', 'preset-finance', NULL, 'taxes', 1);--> statement-breakpoint
INSERT INTO `budget_category` (`id`, `parent_id`, `name`, `preset`, `position`) VALUES ('preset-savings', 'preset-finance', NULL, 'savings', 2);--> statement-breakpoint
INSERT INTO `budget_category` (`id`, `parent_id`, `name`, `preset`, `position`) VALUES ('preset-income', NULL, NULL, 'income', 8);--> statement-breakpoint
INSERT INTO `budget_category` (`id`, `parent_id`, `name`, `preset`, `position`) VALUES ('preset-salary', 'preset-income', NULL, 'salary', 0);--> statement-breakpoint
INSERT INTO `budget_category` (`id`, `parent_id`, `name`, `preset`, `position`) VALUES ('preset-refunds', 'preset-income', NULL, 'refunds', 1);--> statement-breakpoint
INSERT INTO `budget_category` (`id`, `parent_id`, `name`, `preset`, `position`) VALUES ('preset-other_income', 'preset-income', NULL, 'other_income', 2);--> statement-breakpoint
INSERT INTO `budget_category` (`id`, `parent_id`, `name`, `preset`, `position`) VALUES ('preset-other', NULL, NULL, 'other', 9);--> statement-breakpoint
INSERT INTO `budget_category` (`id`, `parent_id`, `name`, `preset`, `position`) VALUES ('preset-gifts', 'preset-other', NULL, 'gifts', 0);--> statement-breakpoint
INSERT INTO `budget_category` (`id`, `parent_id`, `name`, `preset`, `position`) VALUES ('preset-misc', 'preset-other', NULL, 'misc', 1);
