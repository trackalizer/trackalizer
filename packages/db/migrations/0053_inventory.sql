CREATE TABLE `inventory_document` (
	`id` text PRIMARY KEY NOT NULL,
	`item_id` text NOT NULL,
	`paperless_id` integer NOT NULL,
	`role` text DEFAULT 'invoice' NOT NULL,
	`title` text DEFAULT '' NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `inventory_item`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `inventory_document_item_doc_idx` ON `inventory_document` (`item_id`,`paperless_id`);--> statement-breakpoint
CREATE TABLE `inventory_item` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`category` text DEFAULT '' NOT NULL,
	`manufacturer` text DEFAULT '' NOT NULL,
	`model` text DEFAULT '' NOT NULL,
	`serial_number` text DEFAULT '' NOT NULL,
	`location` text DEFAULT '' NOT NULL,
	`purchase_date` text,
	`price` integer,
	`shop` text DEFAULT '' NOT NULL,
	`legal_warranty_months` integer DEFAULT 24,
	`guarantee_until` text,
	`status` text DEFAULT 'in_use' NOT NULL,
	`status_date` text,
	`notes` text DEFAULT '' NOT NULL,
	`receipt_id` text,
	`booking_id` text,
	`asset_id` text,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`receipt_id`) REFERENCES `receipt`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`booking_id`) REFERENCES `budget_booking`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`asset_id`) REFERENCES `budget_asset`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `inventory_item_user_idx` ON `inventory_item` (`user_id`);--> statement-breakpoint
CREATE TABLE `inventory_task` (
	`id` text PRIMARY KEY NOT NULL,
	`item_id` text NOT NULL,
	`title` text NOT NULL,
	`due_date` text,
	`interval_months` integer,
	`done_at` text,
	`cost` integer,
	`note` text DEFAULT '' NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `inventory_item`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `inventory_task_item_idx` ON `inventory_task` (`item_id`);