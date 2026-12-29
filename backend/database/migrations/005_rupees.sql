ALTER TABLE buildings MODIFY currency CHAR(3) NOT NULL DEFAULT 'INR';
UPDATE buildings SET currency = 'INR';
