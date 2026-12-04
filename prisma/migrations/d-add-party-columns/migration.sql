-- Add missing Party columns
ALTER TABLE "parties" ADD COLUMN "aadhaar" VARCHAR(12);
ALTER TABLE "parties" ADD COLUMN "print_name" VARCHAR(255);
ALTER TABLE "parties" ADD COLUMN "previous_year_balance" DECIMAL(19,4) DEFAULT 0;
ALTER TABLE "parties" ADD COLUMN "previous_year_balance_type" VARCHAR(10) DEFAULT 'CR';
