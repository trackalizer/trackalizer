ALTER TABLE `ledger` ADD `budget_category_id` text REFERENCES budget_category(id) ON UPDATE no action ON DELETE set null;--> statement-breakpoint
ALTER TABLE `product` ADD `budget_category_id` text REFERENCES budget_category(id) ON UPDATE no action ON DELETE set null;--> statement-breakpoint
ALTER TABLE `receipt` ADD `booking_id` text REFERENCES budget_booking(id) ON UPDATE no action ON DELETE set null;--> statement-breakpoint
CREATE INDEX `receipt_booking_idx` ON `receipt` (`booking_id`);