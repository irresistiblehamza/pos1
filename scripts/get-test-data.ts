import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

async function main() {
  // 1. Find active company
  const company = await prisma.company.findFirst({
    where: { is_active: true },
    select: { id: true, name: true }
  });
  if (!company) { console.log('No active company found'); return; }
  console.log('Company:', company.name, '| ID:', company.id);

  // 2. Find user linked to company (with default company)
  const userCompany = await prisma.userCompany.findFirst({
    where: { company_id: company.id, is_default: true },
    include: { user: { select: { id: true, email: true, is_active: true } } }
  });
  if (!userCompany || !userCompany.user.is_active) { console.log('No active user with default company'); return; }
  console.log('User:', userCompany.user.email, '| ID:', userCompany.user.id);

  // 3. Find two active warehouses for company
  const warehouses = await prisma.warehouse.findMany({
    where: { company_id: company.id, is_active: true },
    take: 2,
    select: { id: true, code: true, name: true }
  });
  if (warehouses.length < 2) { console.log('Need at least 2 active warehouses, found:', warehouses.length); return; }
  console.log('Warehouse 1 (source):', warehouses[0].code, '| ID:', warehouses[0].id);
  console.log('Warehouse 2 (dest):', warehouses[1].code, '| ID:', warehouses[1].id);

  // 4. Find active item with stock in source warehouse
  const item = await prisma.item.findFirst({
    where: {
      company_id: company.id,
      is_active: true,
      opening_warehouse_id: warehouses[0].id
    },
    select: { id: true, code: true, name: true, opening_stock: true, opening_warehouse_id: true }
  });
  if (!item) { console.log('No active item with stock in source warehouse'); return; }
  console.log('Item:', item.code, '| ID:', item.id);

  // 5. Check StockBalance for item in source warehouse
  const stockBalance = await prisma.stockBalance.findUnique({
    where: { item_id_warehouse_id: { item_id: item.id, warehouse_id: warehouses[0].id } },
    select: { quantity: true }
  });
  const availableQty = stockBalance?.quantity || item.opening_stock || 0;
  console.log('Available stock in source warehouse:', availableQty);

  if (availableQty <= 0) { console.log('WARNING: Source stock is zero or negative'); return; }

  console.log('');
  console.log('=== TEST DATA READY ===');
  console.log('Company:', company.name);
  console.log('User ID:', userCompany.user.id);
  console.log('Source Warehouse ID:', warehouses[0].id);
  console.log('Dest Warehouse ID:', warehouses[1].id);
  console.log('Item ID:', item.id);
  console.log('Available Quantity:', availableQty);
}

main()
  .catch(e => console.error('Error:', e))
  .finally(async () => { await prisma.$disconnect(); await pool.end(); });