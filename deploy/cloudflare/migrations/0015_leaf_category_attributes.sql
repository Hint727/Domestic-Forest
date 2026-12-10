-- Convert known account leaves to attributes, preserving category IDs for historical references.
CREATE TEMP TABLE legacy_leaf_mapping AS
SELECT id AS category_id,parent_id,CASE display_name WHEN '新号' THEN 'account_age' WHEN '老号' THEN 'account_age' WHEN '新注册邮箱' THEN 'account_age' WHEN '老邮箱' THEN 'account_age' WHEN '2FA 账号' THEN 'two_factor' WHEN '手机验证邮箱' THEN 'phone_verified' WHEN 'Premium 账号' THEN 'subscription_plan' WHEN 'Nitro 账号' THEN 'subscription_plan' END AS attribute_key,CASE display_name WHEN '新号' THEN '新号' WHEN '老号' THEN '老号' WHEN '新注册邮箱' THEN '新注册邮箱' WHEN '老邮箱' THEN '老邮箱' WHEN '2FA 账号' THEN '是' WHEN '手机验证邮箱' THEN '是' WHEN 'Premium 账号' THEN 'Premium' WHEN 'Nitro 账号' THEN 'Nitro' END AS attribute_value
FROM categories
WHERE display_name IN ('新号','老号','新注册邮箱','老邮箱','2FA 账号','手机验证邮箱','Premium 账号','Nitro 账号')
AND parent_id IN (SELECT id FROM categories WHERE parent_id IN ('catalog-social','catalog-email'))
AND NOT EXISTS (SELECT 1 FROM categories child WHERE child.parent_id=categories.id);

INSERT INTO product_attributes(id,product_id,attribute_key,attribute_value,sort_order,created_at,updated_at)
SELECT 'taxonomy-'||p.id||'-'||m.attribute_key,p.id,m.attribute_key,m.attribute_value,0,unixepoch(),unixepoch()
FROM products p JOIN legacy_leaf_mapping m ON p.category_id=m.category_id
WHERE NOT EXISTS (SELECT 1 FROM product_attributes a WHERE a.product_id=p.id AND a.attribute_key=m.attribute_key);

-- Conflicting explicit attributes require review and retain their original category.
UPDATE products SET category_id=(SELECT parent_id FROM legacy_leaf_mapping WHERE category_id=products.category_id),updated_at=unixepoch()
WHERE EXISTS (SELECT 1 FROM legacy_leaf_mapping m JOIN product_attributes a
ON a.product_id=products.id AND a.attribute_key=m.attribute_key AND a.attribute_value=m.attribute_value
WHERE m.category_id=products.category_id);

UPDATE categories SET is_deleted=1,updated_at=unixepoch()
WHERE id IN (SELECT category_id FROM legacy_leaf_mapping)
AND NOT EXISTS (SELECT 1 FROM products WHERE products.category_id=categories.id);
DROP TABLE legacy_leaf_mapping;
