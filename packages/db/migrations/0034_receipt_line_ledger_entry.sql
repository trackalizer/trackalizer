ALTER TABLE `receipt_line` ADD `ledger_entry_id` text REFERENCES ledger_entry(id) ON UPDATE no action ON DELETE set null;--> statement-breakpoint
UPDATE `receipt_line` SET `ledger_entry_id` = (
  SELECT e.`id` FROM `ledger_entry` e JOIN `receipt` r ON r.`id` = `receipt_line`.`receipt_id`
  WHERE r.`done_at` IS NOT NULL AND e.`ledger_id` = `receipt_line`.`ledger_id` AND e.`kind` = 'purchase'
    AND e.`date` = r.`date` AND e.`amount` < 0 AND instr(e.`description`, `receipt_line`.`name`) > 0
  ORDER BY e.`created_at` DESC LIMIT 1
) WHERE `ledger_id` IS NOT NULL;
