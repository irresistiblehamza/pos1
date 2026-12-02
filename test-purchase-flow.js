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
  const party = await prisma.party.findFirst();
  const item = await prisma.item.findFirst();
  const company = await prisma.company.findFirst();
  const fy = await prisma.financialYear.findFirst();
  const user = await prisma.user.findFirst();

  if (!vt || !warehouse || !party || !item || !company || !fy || !user) {
    console.error("Missing required seed data!");
    return;
  }

  // Check stock before
  const stockBefore = await prisma.stockLedger.findMany({
    where: { item_id: item.id, warehouse_id: warehouse.id }
  });
  const totalQtyBefore = stockBefore.reduce((acc, curr) => {
    const qty = parseFloat(curr.quantity.toString());
    return curr.direction === 'IN' ? acc + qty : acc - qty;
  }, 0);
  console.log("Stock before:", totalQtyBefore);

  // 1. Create Draft Voucher
  const voucherNo = "PUR-TEST-" + Date.now();
  const voucherData = {
    voucher_type_id: vt.id,
    voucher_number: voucherNo,
    date: new Date(),
    company_id: company.id,
    financial_year_id: fy.id,
    party_id: party.id,
    warehouse_id: warehouse.id,
    status: "DRAFT",
    total_amount: 1000,
    created_by: user.id,
    voucher_lines: {
      create: [
        {
          line_number: 1,
          item_id: item.id,
          warehouse_id: warehouse.id,
          quantity: 10,
          rate: 100,
          amount: 1000,
          unit_id: item.unit_id,
          taxable_amount: 1000
        }
      ]
    }
  };

  const voucher = await prisma.voucher.create({
    data: voucherData,
    include: { voucher_lines: true }
  });
  console.log("Created DRAFT Voucher:", voucher.id, voucher.status);
  console.log("=== IDs FOR API TEST ===");
  console.log("voucherType:", vt.id);
  console.log("warehouse:", warehouse.id);
  console.log("party:", party.id);
  console.log("item:", item.id, item.unit_id);
  console.log("company:", company.id);
  console.log("financialYear:", fy.id);
  console.log("user:", user.id);

  // Check stock after draft (should be unchanged)
  const stockAfterDraft = await prisma.stockLedger.findMany({
    where: { item_id: item.id, warehouse_id: warehouse.id }
  });
  const totalQtyAfterDraft = stockAfterDraft.reduce((acc, curr) => {
    const qty = parseFloat(curr.quantity.toString());
    return curr.direction === 'IN' ? acc + qty : acc - qty;
  }, 0);
  console.log("Stock after DRAFT (should match before):", totalQtyAfterDraft);

  // Since we can't easily call backend routes from here without a running server and auth,
  // let's manually trigger the posting logic if we can or just update status to test.
  // Actually, the goal is to test IF the backend handles 'PURCHASE' correctly.
  // We've already updated the code in vouchers.ts.
}

main().finally(async () => {
  await prisma.$disconnect();
  await pool.end();
});
