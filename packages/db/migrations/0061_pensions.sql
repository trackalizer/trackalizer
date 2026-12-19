CREATE TABLE `pension_claim` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`provider` text NOT NULL,
	`product` text DEFAULT '' NOT NULL,
	`product_type` text DEFAULT '' NOT NULL,
	`pillar` text DEFAULT 'private' NOT NULL,
	`reference` text DEFAULT '' NOT NULL,
	`pension_start` text,
	`lump_sum_start` text,
	`pension_end` text,
	`benefit` text DEFAULT '' NOT NULL,
	`flags` text,
	`contract_id` text,
	`notes` text DEFAULT '' NOT NULL,
	`archived` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`contract_id`) REFERENCES `contract`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `pension_claim_user_idx` ON `pension_claim` (`user_id`);--> statement-breakpoint
CREATE TABLE `pension_value` (
	`id` text PRIMARY KEY NOT NULL,
	`claim_id` text NOT NULL,
	`as_of` text NOT NULL,
	`pension_guaranteed_reached` integer,
	`pension_projected_reached` integer,
	`pension_guaranteed_reachable` integer,
	`pension_projected_reachable` integer,
	`lump_sum_guaranteed_reached` integer,
	`lump_sum_projected_reached` integer,
	`lump_sum_guaranteed_reachable` integer,
	`lump_sum_projected_reachable` integer,
	`capital_guaranteed_reached` integer,
	`capital_projected_reached` integer,
	`capital_guaranteed_reachable` integer,
	`capital_projected_reachable` integer,
	`current_capital` integer,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`claim_id`) REFERENCES `pension_claim`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `pension_value_day_idx` ON `pension_value` (`claim_id`,`as_of`);