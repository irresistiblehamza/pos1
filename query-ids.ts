import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { Pool } from 'pg'

async function main() {
  const pool = new Pool({ connectionString: 'postgresql://postgres:000000@localhost:5432/pos_schema_test_20261129?schema=public' })
  const adapter = new PrismaPg(pool)
  const prisma = new PrismaClient({ adapter })

  const vt = await prisma.voucherType.findFirst({ where: { category: 'PURCHASE' } })
  const warehouse = await prisma.warehouse.findFirst()
  const party = await prisma.party.findFirst()
  const item = await prisma.item.findFirst()
  const company = await prisma.company.findFirst()
  const fy = await prisma.financialYear.findFirst()
  const user = await prisma.user.findFirst()

  console.log('voucherType:', vt)
  console.log('warehouse:', warehouse)
  console.log('party:', party)
  console.log('item:', item)
  console.log('company:', company)
  console.log('financialYear:', fy)
  console.log('user:', user)

  // Find ledgers for PURCHASE voucher
  const ledgers = await prisma.ledger.findMany({ where: { company_id: company.id } })
  console.log('ledgers:', ledgers)

  await prisma.$disconnect()
  await pool.end()
}
main().catch(console.error)