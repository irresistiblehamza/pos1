-- Add category_code to ItemPriceList and proper relation from Party

-- Step 1: Add category_code column with default 'A' for existing records
ALTER TABLE "item_price_lists" ADD COLUMN "category_code" CHAR(1) NOT NULL DEFAULT 'A';

-- Step 2: Update existing records to have category_code 'A' where possible
-- For companies with multiple price lists, we can only safely assign 'A' to the first one
-- This will be handled by the unique constraint creation failing if there are conflicts

-- Step 3: Create unique constraint on (company_id, category_code)
-- This will fail if a company has more than one price list (which would conflict on category_code 'A')
-- If it fails, manual intervention is needed to assign different category codes
ALTER TABLE "item_price_lists" ADD CONSTRAINT "item_price_lists_company_id_category_code_key" UNIQUE ("company_id", "category_code");

-- Step 4: Add foreign key from Party.price_category_id to ItemPriceList.id
ALTER TABLE "parties" ADD CONSTRAINT "parties_price_category_id_fkey"
    FOREIGN KEY ("price_category_id") REFERENCES "item_price_lists"("id")
    ON DELETE SET NULL ON UPDATE NO ACTION;