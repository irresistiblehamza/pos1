import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { Pool } from 'pg'

async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL })
  const adapter = new PrismaPg(pool)
  const prisma = new PrismaClient({ adapter })

  const ledgers = await prisma.ledger.findMany({ take: 10, select: { id: true, name: true, alias: true, group_id: true, is_cash: true, is_bank: true, is_active: true } })
  console.log(JSON.stringify(ledgers, null, 2))
  await prisma.$disconnect()
  await pool.end()
}

main().catch(console.error)