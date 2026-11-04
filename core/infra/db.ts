// PrismaClient 는 프로세스 전체에서 하나만 유지한다.
// Prisma 7 은 연결 문자열을 schema 에서 읽지 않으므로 드라이버 어댑터로 넘긴다.
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'

const g = globalThis as unknown as { prisma?: PrismaClient }

function create() {
  const url = process.env.DATABASE_URL
  if (!url) throw new Error('DATABASE_URL 이 없다')

  return new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  })
}

export const prisma = g.prisma ?? create()

if (process.env.NODE_ENV !== 'production') g.prisma = prisma
