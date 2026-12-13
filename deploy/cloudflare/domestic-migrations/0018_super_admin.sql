ALTER TABLE users ADD COLUMN is_super_admin INTEGER NOT NULL DEFAULT 0 CHECK(is_super_admin IN (0,1));
UPDATE users SET is_super_admin=1 WHERE username='KysonGuan' AND role='ADMIN' AND is_deleted=0;
