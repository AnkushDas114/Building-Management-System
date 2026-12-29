UPDATE buildings SET tax_label = 'GST' WHERE tax_label = 'VAT';
ALTER TABLE buildings ALTER COLUMN tax_label SET DEFAULT 'GST';
