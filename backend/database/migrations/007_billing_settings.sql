ALTER TABLE power_accounts
  ADD COLUMN billing_from DATE NULL,
  ADD COLUMN cycle VARCHAR(10) NOT NULL DEFAULT 'month',
  ADD COLUMN bill_day TINYINT UNSIGNED NOT NULL DEFAULT 1,
  ADD COLUMN auto_bill TINYINT(1) NOT NULL DEFAULT 0;
UPDATE power_accounts a SET a.billing_from = LEAST(
  COALESCE(a.joined_on, CURDATE()),
  COALESCE((SELECT MIN(e.entry_date) FROM power_entries e WHERE e.account_id = a.id), a.joined_on, CURDATE()));
