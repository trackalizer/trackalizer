DROP INDEX `security_price_day_idx`;--> statement-breakpoint
CREATE UNIQUE INDEX `security_price_source_day_idx` ON `security_price` (`isin`,`date`,`source`);