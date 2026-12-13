-- Restore the audit field omitted from the original domestic baseline.
ALTER TABLE operation_logs ADD COLUMN ip_address TEXT;
