import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

async function main() {
  const itemId = '5dd415f8-4767-4339-9490-06c3b138025f';
  const warehouseId = 'ef39b8e6-2e00-495f-820a-c94c216a3d61';

  const stockBefore = await prisma.stockLedger.findMany({
    where: { item_id: itemId, warehouse_id: warehouseId }
  });
  const totalQtyBefore = stockBefore.reduce((acc, curr) => {
    const qty = parseFloat(curr.quantity.toString());
    return curr.direction === 'IN' ? acc + qty : acc - qty;
  }, 0);
  console.log('Stock before:', totalQtyBefore);

  const balance = await prisma.stockBalance.findFirst({
    where: { item_id: itemId, warehouse_id: warehouseId }
  });
  console.log('StockBalance:', balance?.quantity?.toString());
}

main().finally(async () => {
  await prisma.$disconnect();
  await pool.end();
});