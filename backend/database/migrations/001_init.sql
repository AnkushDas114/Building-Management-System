CREATE TABLE users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  phone VARCHAR(40),
  password_hash VARCHAR(255),
  role ENUM('super_admin','owner','manager','technician','tenant_admin','tenant_user') NOT NULL,
  tenant_id INT NULL,
  can_view_bills TINYINT(1) NOT NULL DEFAULT 1,
  status ENUM('invited','active','disabled') NOT NULL DEFAULT 'invited',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE sessions (
  token_hash CHAR(64) PRIMARY KEY, user_id INT NOT NULL, expires_at DATETIME NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE user_tokens (
  id INT AUTO_INCREMENT PRIMARY KEY, user_id INT NOT NULL, token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at DATETIME NOT NULL, used_at DATETIME NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE login_attempts (
  id INT AUTO_INCREMENT PRIMARY KEY, email VARCHAR(190) NOT NULL, ip VARCHAR(64) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, KEY (email, created_at)
);
CREATE TABLE buildings (
  id INT AUTO_INCREMENT PRIMARY KEY, owner_id INT NULL,
  name VARCHAR(150) NOT NULL, code VARCHAR(20) NOT NULL UNIQUE,
  address VARCHAR(255), city VARCHAR(100), country VARCHAR(100),
  currency CHAR(3) NOT NULL DEFAULT 'EUR', tax_label VARCHAR(20) NOT NULL DEFAULT 'VAT',
  tax_rate DECIMAL(5,2) NOT NULL DEFAULT 0,
  next_invoice_no INT NOT NULL DEFAULT 1, next_receipt_no INT NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (owner_id) REFERENCES users(id)
);
CREATE TABLE building_staff (
  building_id INT NOT NULL, user_id INT NOT NULL, PRIMARY KEY (building_id, user_id),
  FOREIGN KEY (building_id) REFERENCES buildings(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE floors (
  id INT AUTO_INCREMENT PRIMARY KEY, building_id INT NOT NULL,
  name VARCHAR(60) NOT NULL, level INT NOT NULL,
  UNIQUE (building_id, level),
  FOREIGN KEY (building_id) REFERENCES buildings(id) ON DELETE CASCADE
);
CREATE TABLE units (
  id INT AUTO_INCREMENT PRIMARY KEY, building_id INT NOT NULL, floor_id INT NOT NULL,
  number VARCHAR(30) NOT NULL, type ENUM('office','shop','flat','storage','parking','other') NOT NULL DEFAULT 'office',
  area DECIMAL(10,2) NOT NULL DEFAULT 0,
  UNIQUE (building_id, number),
  FOREIGN KEY (building_id) REFERENCES buildings(id) ON DELETE CASCADE,
  FOREIGN KEY (floor_id) REFERENCES floors(id)
);
CREATE TABLE tenants (
  id INT AUTO_INCREMENT PRIMARY KEY, building_id INT NOT NULL,
  name VARCHAR(150) NOT NULL, type ENUM('company','person') NOT NULL DEFAULT 'company',
  contact_name VARCHAR(120), email VARCHAR(190) NOT NULL, phone VARCHAR(40),
  id_number VARCHAR(80), address VARCHAR(255),
  status ENUM('active','inactive') NOT NULL DEFAULT 'active',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (building_id) REFERENCES buildings(id)
);
ALTER TABLE users ADD FOREIGN KEY (tenant_id) REFERENCES tenants(id);
CREATE TABLE leases (
  id INT AUTO_INCREMENT PRIMARY KEY, building_id INT NOT NULL, unit_id INT NOT NULL, tenant_id INT NOT NULL,
  start_date DATE NOT NULL, end_date DATE NOT NULL, bill_from DATE NOT NULL,
  lock_in_months INT NOT NULL DEFAULT 0, notice_days INT NOT NULL DEFAULT 90,
  rent_amount DECIMAL(12,2) NOT NULL, service_charge DECIMAL(12,2) NOT NULL DEFAULT 0,
  deposit_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  billing_cycle ENUM('monthly','quarterly','yearly') NOT NULL DEFAULT 'monthly',
  billing_timing ENUM('advance','arrears') NOT NULL DEFAULT 'advance',
  due_days INT NOT NULL DEFAULT 7, grace_days INT NOT NULL DEFAULT 5,
  late_fee_type ENUM('none','fixed','percent') NOT NULL DEFAULT 'none',
  late_fee_value DECIMAL(10,2) NOT NULL DEFAULT 0,
  escalation_percent DECIMAL(5,2) NOT NULL DEFAULT 0,
  status ENUM('active','terminated','expired') NOT NULL DEFAULT 'active',
  terminated_on DATE NULL, notes TEXT,
  FOREIGN KEY (building_id) REFERENCES buildings(id),
  FOREIGN KEY (unit_id) REFERENCES units(id),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
);
CREATE TABLE lease_checklist (
  id INT AUTO_INCREMENT PRIMARY KEY, lease_id INT NOT NULL,
  phase ENUM('move_in','move_out') NOT NULL, item VARCHAR(200) NOT NULL,
  done TINYINT(1) NOT NULL DEFAULT 0, note VARCHAR(255),
  FOREIGN KEY (lease_id) REFERENCES leases(id) ON DELETE CASCADE
);
CREATE TABLE invoices (
  id INT AUTO_INCREMENT PRIMARY KEY, building_id INT NOT NULL, tenant_id INT NOT NULL, lease_id INT NULL,
  number VARCHAR(40) NOT NULL UNIQUE,
  kind ENUM('rent','electricity','maintenance','late_fee','opening','other') NOT NULL,
  period_start DATE NULL, period_end DATE NULL, issue_date DATE NOT NULL, due_date DATE NOT NULL,
  subtotal DECIMAL(12,2) NOT NULL, tax DECIMAL(12,2) NOT NULL DEFAULT 0, total DECIMAL(12,2) NOT NULL,
  paid DECIMAL(12,2) NOT NULL DEFAULT 0, credited DECIMAL(12,2) NOT NULL DEFAULT 0,
  status ENUM('issued','partial','paid','void') NOT NULL DEFAULT 'issued',
  dedupe_key VARCHAR(80) NULL UNIQUE, source_invoice_id INT NULL, notes VARCHAR(255),
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY (building_id, status, due_date),
  FOREIGN KEY (building_id) REFERENCES buildings(id),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (lease_id) REFERENCES leases(id)
);
CREATE TABLE invoice_items (
  id INT AUTO_INCREMENT PRIMARY KEY, invoice_id INT NOT NULL,
  description VARCHAR(255) NOT NULL, quantity DECIMAL(12,3) NOT NULL DEFAULT 1,
  rate DECIMAL(12,4) NOT NULL, amount DECIMAL(12,2) NOT NULL,
  FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE
);
CREATE TABLE payments (
  id INT AUTO_INCREMENT PRIMARY KEY, building_id INT NOT NULL, tenant_id INT NOT NULL,
  receipt_no VARCHAR(40) NOT NULL UNIQUE, amount DECIMAL(12,2) NOT NULL, paid_on DATE NOT NULL,
  method ENUM('bank','cash','cheque','card','online','other') NOT NULL DEFAULT 'bank',
  reference VARCHAR(100), notes VARCHAR(255), recorded_by INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (building_id) REFERENCES buildings(id),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
);
CREATE TABLE payment_allocations (
  id INT AUTO_INCREMENT PRIMARY KEY, payment_id INT NOT NULL, invoice_id INT NOT NULL, amount DECIMAL(12,2) NOT NULL,
  FOREIGN KEY (payment_id) REFERENCES payments(id) ON DELETE CASCADE,
  FOREIGN KEY (invoice_id) REFERENCES invoices(id)
);
CREATE TABLE credit_notes (
  id INT AUTO_INCREMENT PRIMARY KEY, invoice_id INT NOT NULL, amount DECIMAL(12,2) NOT NULL,
  reason VARCHAR(255) NOT NULL, created_by INT NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (invoice_id) REFERENCES invoices(id)
);
CREATE TABLE meters (
  id INT AUTO_INCREMENT PRIMARY KEY, building_id INT NOT NULL, unit_id INT NULL,
  serial VARCHAR(60) NOT NULL, type ENUM('unit','common','main') NOT NULL DEFAULT 'unit',
  initial_reading DECIMAL(12,3) NOT NULL DEFAULT 0, active TINYINT(1) NOT NULL DEFAULT 1,
  UNIQUE (building_id, serial),
  FOREIGN KEY (building_id) REFERENCES buildings(id),
  FOREIGN KEY (unit_id) REFERENCES units(id)
);
CREATE TABLE readings (
  id INT AUTO_INCREMENT PRIMARY KEY, building_id INT NOT NULL, meter_id INT NOT NULL,
  reading_date DATE NOT NULL, value DECIMAL(12,3) NOT NULL,
  reset_start DECIMAL(12,3) NULL, consumption DECIMAL(12,3) NOT NULL DEFAULT 0,
  note VARCHAR(255), invoice_id INT NULL, entered_by INT NULL,
  UNIQUE (meter_id, reading_date), KEY (building_id, reading_date),
  FOREIGN KEY (meter_id) REFERENCES meters(id),
  FOREIGN KEY (invoice_id) REFERENCES invoices(id)
);
CREATE TABLE tariffs (
  id INT AUTO_INCREMENT PRIMARY KEY, building_id INT NOT NULL, effective_from DATE NOT NULL,
  tenant_rate DECIMAL(10,4) NOT NULL, utility_rate DECIMAL(10,4) NOT NULL,
  UNIQUE (building_id, effective_from),
  FOREIGN KEY (building_id) REFERENCES buildings(id) ON DELETE CASCADE
);
CREATE TABLE requests (
  id INT AUTO_INCREMENT PRIMARY KEY, building_id INT NOT NULL, tenant_id INT NULL, unit_id INT NULL,
  category ENUM('electrical','plumbing','cleanliness','lift','security','hvac','other') NOT NULL,
  title VARCHAR(160) NOT NULL, description TEXT,
  priority ENUM('low','medium','high','urgent') NOT NULL DEFAULT 'medium',
  status ENUM('open','assigned','in_progress','resolved','closed','reopened') NOT NULL DEFAULT 'open',
  assigned_to INT NULL, due_at DATETIME NULL, resolved_at DATETIME NULL,
  cost DECIMAL(12,2) NOT NULL DEFAULT 0, charge_to ENUM('owner','tenant') NOT NULL DEFAULT 'owner',
  invoice_id INT NULL, rating TINYINT NULL, feedback VARCHAR(255),
  created_by INT NOT NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (building_id) REFERENCES buildings(id),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (unit_id) REFERENCES units(id),
  FOREIGN KEY (assigned_to) REFERENCES users(id)
);
CREATE TABLE request_comments (
  id INT AUTO_INCREMENT PRIMARY KEY, request_id INT NOT NULL, user_id INT NOT NULL,
  body TEXT NOT NULL, internal TINYINT(1) NOT NULL DEFAULT 0, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (request_id) REFERENCES requests(id) ON DELETE CASCADE
);
CREATE TABLE preventive_tasks (
  id INT AUTO_INCREMENT PRIMARY KEY, building_id INT NOT NULL, title VARCHAR(160) NOT NULL,
  category ENUM('electrical','plumbing','cleanliness','lift','security','hvac','other') NOT NULL,
  frequency_days INT NOT NULL, next_due DATE NOT NULL, last_done DATE NULL, assigned_to INT NULL,
  FOREIGN KEY (building_id) REFERENCES buildings(id) ON DELETE CASCADE
);
CREATE TABLE documents (
  id INT AUTO_INCREMENT PRIMARY KEY, building_id INT NOT NULL, tenant_id INT NULL, lease_id INT NULL, request_id INT NULL,
  name VARCHAR(190) NOT NULL, stored_name VARCHAR(80) NOT NULL, mime VARCHAR(100) NOT NULL, size INT NOT NULL,
  uploaded_by INT NOT NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (building_id) REFERENCES buildings(id)
);
CREATE TABLE expenses (
  id INT AUTO_INCREMENT PRIMARY KEY, building_id INT NOT NULL,
  category ENUM('utility','repair','cleaning','security','tax','insurance','salary','other') NOT NULL,
  description VARCHAR(255) NOT NULL, amount DECIMAL(12,2) NOT NULL, spent_on DATE NOT NULL,
  FOREIGN KEY (building_id) REFERENCES buildings(id)
);
CREATE TABLE announcements (
  id INT AUTO_INCREMENT PRIMARY KEY, building_id INT NULL, floor_id INT NULL,
  title VARCHAR(160) NOT NULL, body TEXT NOT NULL, created_by INT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (building_id) REFERENCES buildings(id) ON DELETE CASCADE,
  FOREIGN KEY (floor_id) REFERENCES floors(id) ON DELETE CASCADE
);
CREATE TABLE notifications (
  id INT AUTO_INCREMENT PRIMARY KEY, user_id INT NOT NULL, title VARCHAR(190) NOT NULL, body TEXT NOT NULL,
  link VARCHAR(190), read_at DATETIME NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY (user_id, read_at),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE email_queue (
  id INT AUTO_INCREMENT PRIMARY KEY, to_email VARCHAR(190) NOT NULL, subject VARCHAR(190) NOT NULL, body TEXT NOT NULL,
  status ENUM('pending','sent','failed') NOT NULL DEFAULT 'pending', attempts INT NOT NULL DEFAULT 0, error VARCHAR(255),
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, sent_at DATETIME NULL
);
CREATE TABLE reminder_log (
  ref VARCHAR(60) NOT NULL PRIMARY KEY, sent_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE settings (name VARCHAR(60) PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE audit_log (
  id INT AUTO_INCREMENT PRIMARY KEY, user_id INT NULL, action VARCHAR(40) NOT NULL, entity VARCHAR(40) NOT NULL,
  entity_id INT NULL, details TEXT, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
