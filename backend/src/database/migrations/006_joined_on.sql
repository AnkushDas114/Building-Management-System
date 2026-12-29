ALTER TABLE power_accounts ADD COLUMN joined_on DATE NULL;
UPDATE power_accounts a SET a.joined_on = COALESCE(
  (SELECT MIN(l.start_date) FROM leases l JOIN units u ON u.id = l.unit_id WHERE l.tenant_id = a.tenant_id AND u.floor_id = a.floor_id),
  (SELECT MIN(e.entry_date) FROM power_entries e WHERE e.account_id = a.id),
  CURDATE());
