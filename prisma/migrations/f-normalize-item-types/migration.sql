-- Normalize Item Types to STOCK/NON_STOCK/SERVICE classification
--
-- Mapping (only for legacy values):
--   PRODUCT        -> STOCK
--   RAW_MATERIAL   -> STOCK
--   FINISHED_GOOD  -> STOCK
--   NULL           -> STOCK
--   SERVICE        -> unchanged
--   Other values   -> unchanged

-- Step 1: Update only legacy records to new classification
UPDATE "items"
SET "item_type" = 'STOCK'
WHERE "item_type" IN ('PRODUCT', 'RAW_MATERIAL', 'FINISHED_GOOD')
   OR "item_type" IS NULL;

-- Step 2: Change the default value for item_type column to 'STOCK'
ALTER TABLE "items" ALTER COLUMN "item_type" SET DEFAULT 'STOCK';