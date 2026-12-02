import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { Pool } from 'pg'

async function main() {
  const pool = new Pool({ connectionString: 'postgresql://postgres:000000@localhost:5432/pos_schema_test_20261129?schema=public' })
  const adapter = new PrismaPg(pool)
  const prisma = new PrismaClient({ adapter })

  const vouchers = await prisma.voucher.findMany({
    where: { voucher_number: { startsWith: 'PUR-API-TEST' } },
    include: { voucher_lines: { include: { ledgers: true, items: true, warehouses: true } } }
  })
  console.log('Vouchers:', JSON.stringify(vouchers, null, 2))

  await prisma.$disconnect()
  await pool.end()
}
main().catch(console.error)