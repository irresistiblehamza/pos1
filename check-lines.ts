import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { Pool } from 'pg'

async function main() {
  const pool = new Pool({ connectionString: 'postgresql://postgres:000000@localhost:5432/pos_schema_test_20261129?schema=public' })
  const adapter = new PrismaPg(pool)
  const prisma = new PrismaClient({ adapter })

  const vouchers = await prisma.voucher.findMany({
    where: { voucher_number: { startsWith: 'PUR-API-TEST' } },
    include: { voucher_lines: true }
  })
  vouchers.forEach(v => {
    console.log('Voucher:', v.voucher_number, 'Status:', v.status)
    v.voucher_lines.forEach(l => {
      console.log('  Line:', l.id, 'ledger_id:', l.ledger_id, 'debit_amount:', l.debit_amount, 'credit_amount:', l.credit_amount)
    })
  })

  await prisma.$disconnect()
  await pool.end()
}
main().catch(console.error)