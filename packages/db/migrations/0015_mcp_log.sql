CREATE TABLE `mcp_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`token_id` text,
	`token_name` text,
	`user_id` text,
	`ip_address` text,
	`user_agent` text,
	`method` text NOT NULL,
	`tool` text,
	`args` text,
	`outcome` text NOT NULL,
	`status` integer NOT NULL,
	`duration_ms` integer NOT NULL,
	FOREIGN KEY (`token_id`) REFERENCES `api_token`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `mcp_log_created_idx` ON `mcp_log` (`created_at`);--> statement-breakpoint
CREATE INDEX `mcp_log_ip_created_idx` ON `mcp_log` (`ip_address`,`created_at`);--> statement-breakpoint
CREATE INDEX `mcp_log_user_created_idx` ON `mcp_log` (`user_id`,`created_at`);