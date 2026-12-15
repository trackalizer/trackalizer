DROP INDEX `security_price_source_day_idx`;--> statement-breakpoint
ALTER TABLE `security_price` ADD `user_id` text REFERENCES user(id) ON DELETE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX `security_price_user_source_day_idx` ON `security_price` (`isin`,`date`,`source`,`user_id`) WHERE "security_price"."user_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `security_price_source_day_idx` ON `security_price` (`isin`,`date`,`source`) WHERE "security_price"."user_id" is null;--> statement-breakpoint
-- Prices written by a person or a token (by hand, MCP, DKB export) go to the accounts holding the
-- security (a copy for each), the rest to the oldest admin; fetched prices stay shared
INSERT INTO `security_price` (`isin`, `date`, `price`, `source`, `user_id`, `created_at`)
  SELECT sp.`isin`, sp.`date`, sp.`price`, sp.`source`, h.`user_id`, sp.`created_at`
  FROM `security_price` sp
  JOIN (SELECT DISTINCT p.`user_id`, t.`isin` FROM `portfolio_tx` t JOIN `portfolio` p ON p.`id` = t.`portfolio_id` WHERE t.`isin` IS NOT NULL) h ON h.`isin` = sp.`isin`
  WHERE sp.`user_id` IS NULL AND sp.`source` IN ('manual', 'mcp', 'dkb');--> statement-breakpoint
DELETE FROM `security_price`
  WHERE `user_id` IS NULL AND `source` IN ('manual', 'mcp', 'dkb')
    AND `isin` IN (SELECT t.`isin` FROM `portfolio_tx` t WHERE t.`isin` IS NOT NULL);--> statement-breakpoint
UPDATE `security_price`
  SET `user_id` = (SELECT `id` FROM `user` WHERE `role` = 'admin' ORDER BY `created_at` LIMIT 1)
  WHERE `user_id` IS NULL AND `source` IN ('manual', 'mcp', 'dkb');
