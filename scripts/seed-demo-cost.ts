/**
 * 화면을 눌러보기 위한 예시 데이터. 계약 네 건과 고시 환율 한 줄을 넣는다.
 * **service 를 거쳐 넣는다** — 월 환산 계산이 service 에 있고, 손으로 넣으면
 * 화면이 실제와 다른 숫자를 보게 된다.
 */
import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import { kstToday } from '@/core/domain/day'
import { createSoftware } from '@/modules/account/service'
import { createContract, createPayment } from '@/modules/cost/service'

const ctx: Ctx = { userId: 'seed', role: 'SUPERADMIN', personId: null }

function day(n: number): string {
  const d = new Date(`${kstToday()}T00:00:00.000Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

async function software(name: string, type: 'SAAS' | 'PACKAGE', vendor: string) {
  const found = await prisma.software.findUnique({ where: { name } })
  if (found) return found.id
  return (await createSoftware(ctx, { name, vendor, type, note: null })).id
}

async function main() {
  const figma = await software('Figma', 'SAAS', 'Figma Inc.')
  const ms = await software('MS 365', 'SAAS', 'Microsoft')
  const adobe = await software('Adobe CC', 'SAAS', 'Adobe')
  const hwp = await software('한글 2024', 'PACKAGE', '한글과컴퓨터')
  const notion = await software('Notion', 'SAAS', 'Notion Labs')

  // 어제 자 고시. 자동 적용이 7일 안의 고시만 쓰므로 오늘에서 센다.
  await prisma.fxRate.upsert({
    where: { date_currency: { date: new Date(`${day(-1)}T00:00:00.000Z`), currency: 'USD' } },
    update: {},
    create: {
      date: new Date(`${day(-1)}T00:00:00.000Z`), currency: 'USD',
      rate: '1466.666667' as unknown as never, source: '한국수출입은행 매매기준율',
    },
  })

  const soon = await createContract(ctx, {
    name: 'Figma 조직 연간', vendor: 'Figma Inc.', cycle: 'ANNUAL',
    amount: '3960000', currency: 'KRW',
    startDate: '2026-01-01', endDate: day(18),
    renewDate: null, autoRenew: true, softwareIds: [figma],
  })
  await createPayment(ctx, {
    contractId: soon.id, paidAt: '2026-01-05',
    amountForeign: null, currency: null, fxRate: null, fxSource: null,
    amountKrw: '3960000', note: '연납', period: null,
  })

  await createContract(ctx, {
    name: 'MS 365 E3', vendor: 'Microsoft', cycle: 'MONTHLY',
    amount: '1850000', currency: 'KRW',
    startDate: '2026-01-01', endDate: day(120),
    renewDate: null, autoRenew: true, softwareIds: [ms],
  })

  // 외화 + 수기 환율. 시작일이 과거라 그 날짜 고시가 없다 — 과거 계약을 옮겨 적는
  // 실제 상황과 같다. 갱신일이 이미 지나 "지남" 으로 올라와야 한다.
  await createContract(ctx, {
    name: 'Adobe CC 5석', vendor: 'Adobe', cycle: 'ANNUAL',
    amount: '2700', currency: 'USD',
    fxAuto: false, fxRate: '1466.666667', fxSource: '계약 당시 전표 환율',
    startDate: '2026-02-01', endDate: day(-12),
    renewDate: null, autoRenew: false, softwareIds: [adobe],
  })

  // 외화 + 자동 적용. 기준일이 오늘이라 어제 자 고시를 가져온다.
  await createContract(ctx, {
    name: 'Notion 팀 연간', vendor: 'Notion Labs', cycle: 'ANNUAL',
    amount: '1200', currency: 'USD',
    startDate: day(0), endDate: day(364),
    renewDate: null, autoRenew: true, softwareIds: [notion],
  })

  await createContract(ctx, {
    name: '한글 2024 영구', vendor: '한글과컴퓨터', cycle: 'ONETIME',
    amount: '1200000', currency: 'KRW',
    startDate: '2026-03-01', endDate: '2027-02-28',
    renewDate: null, autoRenew: false, softwareIds: [hwp],
  })

  console.log(
    '계약', await prisma.contract.count(),
    '· 월 환산', await prisma.costAccrual.count(),
    '· 결제', await prisma.payment.count(),
  )
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
