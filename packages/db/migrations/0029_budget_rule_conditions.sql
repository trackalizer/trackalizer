PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_budget_rule` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`field` text DEFAULT 'any' NOT NULL,
	`text` text DEFAULT '' NOT NULL,
	`counterparty_text` text DEFAULT '' NOT NULL,
	`purpose_text` text DEFAULT '' NOT NULL,
	`amount_min` integer,
	`amount_max` integer,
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
INSERT INTO `__new_budget_rule`("id", "user_id", "field", "text", "counterparty_text", "purpose_text", "amount_min", "amount_max", "direction", "account_id", "category_id", "transfer", "position", "created_at") SELECT "id", "user_id", 'any', CASE WHEN "field" = 'any' THEN "text" ELSE '' END, CASE WHEN "field" = 'counterparty' THEN "text" ELSE '' END, CASE WHEN "field" = 'purpose' THEN "text" ELSE '' END, NULL, NULL, "direction", "account_id", "category_id", "transfer", "position", "created_at" FROM `budget_rule`;--> statement-breakpoint
DROP TABLE `budget_rule`;--> statement-breakpoint
ALTER TABLE `__new_budget_rule` RENAME TO `budget_rule`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `budget_rule_user_idx` ON `budget_rule` (`user_id`);