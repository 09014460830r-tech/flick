-- Manual ordering inside a bucket: lower rank sits higher. Existing tasks keep
-- their newest-first order.
ALTER TABLE tasks ADD COLUMN rank REAL;
UPDATE tasks SET rank = -created_at;
