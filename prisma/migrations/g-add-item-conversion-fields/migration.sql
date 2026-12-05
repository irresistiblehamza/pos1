-- Add Item-specific Unit Conversion fields
--
-- Conversion configuration:
-- - MAIN_TO_ALTERNATE: alternate quantity = main quantity × factor
-- - ALTERNATE_TO_MAIN: main quantity = alternate quantity × factor
-- - Factor must be greater than zero
-- - StockBalance and StockLedger quantities remain in Main Unit
-- - Historical ledger quantities must not change when an Item's factor changes
-- - Existing UnitConversion pair table remains untouched
-- - No voucher conversion, stock movement, or negative-stock policy changes in this task
--
-- Migration name: g-add-item-conversion-fields (after f-normalize-item-types)
-- Column types: conversion_factor DECIMAL(19,6), conversion_direction VARCHAR(30)
--
-- CHECK constraint logic:
-- 1) Allow legacy Items with both conversion fields NULL (conversion unavailable), even if alternate_unit_id is populated
-- 2) Reject partial configurations (only one of factor/direction set)
-- 3) For fully configured conversion:
--    - unit_id must be NOT NULL
--    - alternate_unit_id must be NOT NULL
--    - conversion_factor > 0
--    - conversion_direction IN ('MAIN_TO_ALTERNATE', 'ALTERNATE_TO_MAIN')
-- 4) Use NOT VALID to not reject existing legacy rows immediately
-- 5) No data cleanup performed; existing Item records are not altered

-- Step 1: Add conversion_factor column if not exists
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'items' AND column_name = 'conversion_factor'
  ) THEN
    ALTER TABLE "items" ADD COLUMN "conversion_factor" DECIMAL(19,6);
  END IF;
END $$;

-- Step 2: Add conversion_direction column if not exists
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'items' AND column_name = 'conversion_direction'
  ) THEN
    ALTER TABLE "items" ADD COLUMN "conversion_direction" VARCHAR(30);
  END IF;
END $$;

-- Step 3: Create CHECK constraint for valid conversion configuration
-- Logic: (both NULL) OR (factor NOT NULL AND direction NOT NULL AND unit_id IS NOT NULL AND alternate_unit_id IS NOT NULL AND factor > 0 AND direction IN approved values)
-- Using NOT VALID to skip legacy row validation
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_name = 'items_conversion_factor_check' AND table_name = 'items'
  ) THEN
    ALTER TABLE "items"
    ADD CONSTRAINT "items_conversion_factor_check"
    CHECK (
        -- Legacy Items: both conversion fields NULL is valid (conversion unavailable)
        -- This is allowed even if alternate_unit_id is populated
        (conversion_factor IS NULL AND conversion_direction IS NULL)

        OR

        -- Fully configured conversion: all required fields present and valid
        (
            conversion_factor IS NOT NULL
            AND conversion_direction IS NOT NULL
            AND unit_id IS NOT NULL
            AND alternate_unit_id IS NOT NULL
            AND conversion_factor > 0
            AND conversion_direction IN ('MAIN_TO_ALTERNATE', 'ALTERNATE_TO_MAIN')
        )
    ) NOT VALID;
  END IF;
END $$;

-- Step 4: Validate the constraint (optional: can be done later for legacy rows)
-- No data cleanup performed; legacy Items with NULL conversion values remain valid
-- Existing Item records are not altered; conversion is simply unavailable until configured