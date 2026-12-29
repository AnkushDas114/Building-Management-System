ALTER TABLE power_accounts ADD COLUMN start_reading DECIMAL(12,3) NOT NULL DEFAULT 0;
ALTER TABLE power_entries ADD COLUMN reading DECIMAL(12,3) NULL, ADD COLUMN reset_start DECIMAL(12,3) NULL;
UPDATE power_entries e JOIN (SELECT id, SUM(units) OVER (PARTITION BY account_id ORDER BY entry_date) AS total FROM power_entries) x ON x.id = e.id
SET e.reading = x.total;
UPDATE power_entries e JOIN power_accounts a ON a.id = e.account_id
JOIN (SELECT u.floor_id, l.tenant_id, r.reading_date, SUM(r.value) AS v FROM readings r JOIN meters m ON m.id = r.meter_id JOIN units u ON u.id = m.unit_id
      JOIN leases l ON l.unit_id = u.id AND r.reading_date BETWEEN l.start_date AND COALESCE(l.terminated_on, l.end_date)
      GROUP BY u.floor_id, l.tenant_id, r.reading_date) o
  ON o.floor_id = a.floor_id AND o.tenant_id = a.tenant_id AND o.reading_date = e.entry_date
SET e.reading = o.v;
UPDATE power_accounts a
JOIN (SELECT account_id, MIN(entry_date) AS first FROM power_entries GROUP BY account_id) m ON m.account_id = a.id
JOIN power_entries e ON e.account_id = a.id AND e.entry_date = m.first
SET a.start_reading = GREATEST(e.reading - e.units, 0);
