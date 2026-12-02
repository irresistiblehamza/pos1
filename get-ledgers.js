import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

async function main() {
  const ledgers = await prisma.ledger.findMany({
    include: { account_groups: true }
  });
  ledgers.forEach(l => console.log(l.id, l.code, l.name, l.group_id, l.account_groups?.name));
}

main().finally(async () => {
  await prisma.$disconnect();
  await pool.end();
});