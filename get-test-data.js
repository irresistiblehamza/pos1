import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

async function main() {
  const vt = await prisma.voucherType.findFirst({ where: { category: 'PURCHASE' } });
  const warehouse = await prisma.warehouse.findFirst();
  const party = await prisma.party.findFirst({ where: { type: 'SUPPLIER' } });
  const item = await prisma.item.findFirst();
  const company = await prisma.company.findFirst();
  const fy = await prisma.financialYear.findFirst();
  const user = await prisma.user.findFirst();

  console.log('VoucherType:', JSON.stringify(vt, null, 2));
  console.log('Warehouse:', JSON.stringify(warehouse, null, 2));
  console.log('Party:', JSON.stringify(party, null, 2));
  console.log('Item:', JSON.stringify(item, null, 2));
  console.log('Company:', JSON.stringify(company, null, 2));
  console.log('FinancialYear:', JSON.stringify(fy, null, 2));
  console.log('User:', JSON.stringify(user, null, 2));
}

main().finally(async () => {
  await prisma.$disconnect();
  await pool.end();
});