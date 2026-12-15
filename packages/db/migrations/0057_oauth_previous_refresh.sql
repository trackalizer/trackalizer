ALTER TABLE `api_token` ADD `previous_refresh_hash` text;--> statement-breakpoint
CREATE UNIQUE INDEX `api_token_previousRefreshHash_unique` ON `api_token` (`previous_refresh_hash`);