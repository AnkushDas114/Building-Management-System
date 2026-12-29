ALTER TABLE tariffs
  ADD COLUMN tenant_id INT NULL,
  ADD COLUMN tenant_key INT AS (COALESCE(tenant_id, 0)) VIRTUAL,
  MODIFY utility_rate DECIMAL(10,4) NULL,
  ADD UNIQUE KEY tariff_scope_date (building_id, effective_from, tenant_key),
  DROP INDEX building_id,
  ADD FOREIGN KEY (tenant_id) REFERENCES tenants(id);
