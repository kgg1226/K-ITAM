import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'

/**
 * OS 선택지가 있는 상태를 만든다(03-decisions 13-450 · 리뷰 R-420). 검증 환경은 종료일 수집이 돌지 않아 `os_eol` 이 비어 있을 수 있다.
 * 없던 행만 만들고, 돌려준 함수로 만든 행만 삭제한다 — 다른 테스트가 넣은 행은 건드리지 않는다.
 */
const ROWS = [
  { product: 'windows', release: '11-26h2', edition: 'w', label: '11 26H2 (W)' },
  { product: 'windows', release: '11-25h2', edition: 'w', label: '11 25H2 (W)' },
  { product: 'windows', release: '11-24h2', edition: 'w', label: '11 24H2 (W)' },
  { product: 'windows', release: '11-24h2', edition: 'e', label: '11 24H2 (E)' },
  { product: 'windows', release: '10-22h2', edition: '', label: '10 22H2' },
  { product: 'macos', release: '26', edition: '', label: '26 Tahoe' },
  { product: 'ubuntu', release: '24.04', edition: '', label: '24.04 LTS' },
] as const

export const osDb = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })

export async function seedOsChoices(): Promise<() => Promise<void>> {
  const c = osDb()
  const made: { product: string; release: string; edition: string }[] = []
  const future = new Date(Date.now() + 700 * 86_400_000)
  for (const r of ROWS) {
    const key = { product: r.product, release: r.release, edition: r.edition }
    const had = await c.osEol.findUnique({ where: { product_release_edition: key } })
    if (had) continue
    await c.osEol.create({ data: { ...r, eolDate: future, policyLink: 'https://learn.microsoft.com/windows/release-health/' } })
    made.push(key)
  }
  return async () => {
    for (const k of made) await c.osEol.deleteMany({ where: k })
    await c.$disconnect()
  }
}
