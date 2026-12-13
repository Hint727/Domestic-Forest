-- Reassign products from legacy flat categories before permanently deleting them.
UPDATE products
SET category_id = CASE
  WHEN lower(trim(COALESCE((SELECT display_name FROM categories WHERE id=products.category_id),(SELECT name FROM categories WHERE id=products.category_id)))) = 'ai' THEN 'subscription-ai'
  WHEN lower(trim(COALESCE((SELECT display_name FROM categories WHERE id=products.category_id),(SELECT name FROM categories WHERE id=products.category_id)))) IN ('discord','discard') THEN 'platform-discord'
  WHEN lower(trim(COALESCE((SELECT display_name FROM categories WHERE id=products.category_id),(SELECT name FROM categories WHERE id=products.category_id)))) = 'twitter' THEN 'platform-twitter'
  ELSE category_id
END
WHERE category_id IN (
  SELECT id FROM categories
  WHERE id NOT IN ('platform-twitter','platform-discord','subscription-ai')
    AND lower(trim(COALESCE(display_name,name))) IN ('ai','twitter','discord','discard')
);

DELETE FROM categories
WHERE id NOT IN ('platform-twitter','platform-discord','subscription-ai')
  AND lower(trim(COALESCE(display_name,name))) IN ('ai','twitter','discord','discard');
