CREATE TABLE power_accounts (
  id INT AUTO_INCREMENT PRIMARY KEY, building_id INT NOT NULL, floor_id INT NOT NULL, tenant_id INT NOT NULL,
  rate DECIMAL(10,4) NOT NULL, active TINYINT(1) NOT NULL DEFAULT 1,
  UNIQUE (floor_id, tenant_id),
  FOREIGN KEY (building_id) REFERENCES buildings(id) ON DELETE CASCADE,
  FOREIGN KEY (floor_id) REFERENCES floors(id),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
);
CREATE TABLE power_entries (
  id INT AUTO_INCREMENT PRIMARY KEY, building_id INT NOT NULL, account_id INT NOT NULL,
  entry_date DATE NOT NULL, units DECIMAL(12,3) NOT NULL,
  rate DECIMAL(10,4) NULL, invoice_id INT NULL, entered_by INT NULL,
  UNIQUE (account_id, entry_date), KEY (building_id, entry_date),
  FOREIGN KEY (account_id) REFERENCES power_accounts(id) ON DELETE CASCADE,
  FOREIGN KEY (invoice_id) REFERENCES invoices(id)
);
INSERT IGNORE INTO power_accounts (building_id, floor_id, tenant_id, rate)
SELECT u.building_id, u.floor_id, l.tenant_id, COALESCE(
    (SELECT t.tenant_rate FROM tariffs t WHERE t.tenant_id = l.tenant_id AND t.effective_from <= CURDATE() ORDER BY t.effective_from DESC LIMIT 1),
    (SELECT t.tenant_rate FROM tariffs t WHERE t.building_id = u.building_id AND t.tenant_id IS NULL AND t.effective_from <= CURDATE() ORDER BY t.effective_from DESC LIMIT 1), 0)
FROM meters m JOIN units u ON u.id = m.unit_id
JOIN leases l ON l.unit_id = u.id AND CURDATE() BETWEEN l.start_date AND COALESCE(l.terminated_on, l.end_date)
WHERE m.type = 'unit';
INSERT INTO power_entries (building_id, account_id, entry_date, units, rate, invoice_id)
SELECT a.building_id, a.id, r.reading_date, SUM(r.consumption), MAX(IF(r.invoice_id IS NULL, NULL, a.rate)), MAX(r.invoice_id)
FROM readings r JOIN meters m ON m.id = r.meter_id JOIN units u ON u.id = m.unit_id
JOIN leases l ON l.unit_id = u.id AND r.reading_date BETWEEN l.start_date AND COALESCE(l.terminated_on, l.end_date)
JOIN power_accounts a ON a.floor_id = u.floor_id AND a.tenant_id = l.tenant_id
GROUP BY a.building_id, a.id, r.reading_date;
