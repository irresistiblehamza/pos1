import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { Pool } from 'pg'

async function main() {
  const pool = new Pool({ connectionString: 'postgresql://postgres:000000@localhost:5432/pos_schema_test_20261129?schema=public' })
  const adapter = new PrismaPg(pool)
  const prisma = new PrismaClient({ adapter })

  const user = await prisma.user.findFirst()
  console.log('User:', user)

  await prisma.$disconnect()
  await pool.end()
}
main().catch(console.error)