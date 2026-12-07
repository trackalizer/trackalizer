ALTER TABLE `stock_item` ADD `daily_use` real;--> statement-breakpoint
ALTER TABLE `stock_item` ADD `used_through` text;--> statement-breakpoint
ALTER TABLE `stock_item` ADD `reorder_days` integer;--> statement-breakpoint
ALTER TABLE `stock_item` ADD `reorder_listed` integer DEFAULT false NOT NULL;