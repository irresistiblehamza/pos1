-- Create user_roles table
CREATE TABLE IF NOT EXISTS "user_roles" (
    "user_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("user_id", "company_id", "role_id")
);

-- Add foreign key constraints
ALTER TABLE "user_roles"
ADD CONSTRAINT "user_roles_user_id_company_id_fkey"
FOREIGN KEY ("user_id", "company_id")
REFERENCES "user_companies" ("user_id", "company_id")
ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "user_roles"
ADD CONSTRAINT "user_roles_role_id_fkey"
FOREIGN KEY ("role_id")
REFERENCES "roles" ("id")
ON DELETE CASCADE ON UPDATE NO ACTION;

-- Add indexes
CREATE INDEX IF NOT EXISTS "idx_user_roles_company" ON "user_roles" ("company_id");
CREATE INDEX IF NOT EXISTS "idx_user_roles_user" ON "user_roles" ("user_id");
CREATE INDEX IF NOT EXISTS "idx_user_roles_role" ON "user_roles" ("role_id");

-- Backfill existing role_id assignments from user_companies into user_roles
INSERT INTO "user_roles" ("user_id", "company_id", "role_id")
SELECT "user_id", "company_id", "role_id"
FROM "user_companies"
WHERE "role_id" IS NOT NULL
ON CONFLICT ("user_id", "company_id", "role_id") DO NOTHING;