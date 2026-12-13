-- Hide the three legacy flat categories after the hierarchical catalog is installed.
-- Products and historical orders remain untouched and can be reassigned in admin.
UPDATE categories
SET is_deleted=1, updated_at=unixepoch()
WHERE id NOT IN ('platform-twitter','platform-discord','subscription-ai')
  AND lower(trim(COALESCE(display_name,name))) IN ('ai','twitter','discord','discard');
