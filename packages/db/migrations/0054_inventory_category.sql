ALTER TABLE `inventory_item` ADD `budget_category_id` text REFERENCES budget_category(id) ON UPDATE no action ON DELETE set null;
