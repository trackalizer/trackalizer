ALTER TABLE `shopping_item` ADD `ledger_id` text REFERENCES ledger(id) ON UPDATE no action ON DELETE set null;--> statement-breakpoint
ALTER TABLE `shopping_item` ADD `ledger_entry_id` text REFERENCES ledger_entry(id) ON UPDATE no action ON DELETE set null;--> statement-breakpoint
ALTER TABLE `shopping_usual` ADD `ledger_id` text REFERENCES ledger(id) ON UPDATE no action ON DELETE set null;