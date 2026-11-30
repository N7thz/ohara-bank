import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '../../prisma/generated/client'

const globalForPrisma = globalThis as unknown as {
	prisma: PrismaClient | undefined
	prismaClass: typeof PrismaClient | undefined
}

const connectionString = process.env.DATABASE_URL
if (!connectionString) throw new Error('DATABASE_URL não definido')
const adapter = new PrismaPg({ connectionString })

// Em dev o cliente sobrevive ao hot reload; depois de um `prisma generate` a classe muda e o
// cliente antigo não teria os modelos novos, então é recriado
const cached = globalForPrisma.prismaClass === PrismaClient ? globalForPrisma.prisma : undefined
if (!cached) void globalForPrisma.prisma?.$disconnect().catch(() => {})

export const prisma = cached ?? new PrismaClient({ adapter })

if (process.env.NODE_ENV !== 'production') {
	globalForPrisma.prisma = prisma
	globalForPrisma.prismaClass = PrismaClient
}
