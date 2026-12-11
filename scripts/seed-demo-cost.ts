/**
 * 화면을 눌러보기 위한 예시 데이터. 계약 네 건과 고시 환율 한 줄을 넣는다.
 * **service 를 거쳐 넣는다** — 월 환산 계산이 service 에 있고, 손으로 넣으면
 * 화면이 실제와 다른 숫자를 보게 된다.
 */
import { prisma } from '@/core/infra/db'
import { roleCtx } from '@/core/domain/auth/ctx'
import { dayOf, kstToday } from '@/core/domain/day'
import { assignAccount, createPlan, createSoftware } from '@/modules/account/service'
import { changePersonStatus, createPerson } from '@/modules/directory/service'
import { createContract, createPayment, terminateContract } from '@/modules/cost/service'

// 예시 데이터를 넣는 사람 — 최고 관리자로 넣는다. 이력에는 수행자 'seed' 로 남는다.
const ctx = roleCtx('seed', 'SUPERADMIN')

function day(n: number): string {
  const d = new Date(`${kstToday()}T00:00:00.000Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return dayOf(d)!
}

async function software(name: string, type: 'SAAS' | 'PACKAGE', vendor: string) {
  const found = await prisma.software.findUnique({ where: { name } })
  if (found) return found.id
  return (await createSoftware(ctx, { name, vendor, type, note: null })).id
}

/** 사람이 있어야 계정을 붙인다. 이미 있으면 그대로 쓴다. */
async function person(email: string, name: string) {
  const found = await prisma.person.findUnique({ where: { email } })
  if (found) return found.id
  return (await createPerson(ctx, { email, name, orgId: null, jobRoleId: null })).id
}

async function main() {
  const sketchline = await software('Sketchline', 'SAAS', 'Sketchline Inc.')
  const docu = await software('Docuplex', 'SAAS', 'Docuplex Corp.')
  const pixelwave = await software('Pixelwave Studio', 'SAAS', 'Pixelwave Inc.')
  const gm = await software('글마루 2024', 'PACKAGE', '글마루소프트')
  const notewell = await software('Notewell', 'SAAS', 'Notewell Labs')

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
    name: 'Sketchline 조직 연간', vendor: 'Sketchline Inc.', cycle: 'ANNUAL',
    amount: '3960000', currency: 'KRW',
    startDate: '2026-01-01', endDate: day(18),
    renewDate: null, autoRenew: true, softwareIds: [sketchline],
  })
  await createPayment(ctx, {
    contractId: soon.id, paidAt: '2026-01-05',
    amountForeign: null, currency: null, fxRate: null, fxSource: null,
    amountKrw: '3960000', note: '연납', period: null,
  })

  const docuplex = await createContract(ctx, {
    name: 'Docuplex E3', vendor: 'Docuplex Corp.', cycle: 'MONTHLY',
    amount: '1850000', currency: 'KRW',
    startDate: '2026-01-01', endDate: day(120),
    renewDate: null, autoRenew: true, softwareIds: [docu],
  })

  // 최근 석 달치 결제. 기본 기간(최근 6달)에 실제 지출이 보여야 화면을 읽을 수 있다.
  for (const back of [0, 1, 2]) {
    await createPayment(ctx, {
      contractId: docuplex.id, paidAt: day(-back * 30 - 3),
      amountForeign: null, currency: null, fxRate: null, fxSource: null,
      amountKrw: '1850000', note: `${back === 0 ? '이번' : `${back}달 전`} 청구분`, period: null,
    })
  }

  // 외화 + 수기 환율. 시작일이 과거라 그 날짜 고시가 없다 — 과거 계약을 옮겨 적는
  // 실제 상황과 같다. 갱신일이 이미 지나 "지남" 으로 올라와야 한다.
  await createContract(ctx, {
    name: 'Pixelwave Studio 5석', vendor: 'Pixelwave Inc.', cycle: 'ANNUAL',
    amount: '2700', currency: 'USD',
    fxAuto: false, fxRate: '1466.666667', fxSource: '계약 당시 전표 환율',
    startDate: '2026-02-01', endDate: day(-12),
    renewDate: null, autoRenew: false, softwareIds: [pixelwave],
  })

  // 외화 + 자동 적용. 기준일이 오늘이라 어제 자 고시를 가져온다.
  await createContract(ctx, {
    name: 'Notewell 팀 연간', vendor: 'Notewell Labs', cycle: 'ANNUAL',
    amount: '1200', currency: 'USD',
    startDate: day(0), endDate: day(364),
    renewDate: null, autoRenew: true, softwareIds: [notewell],
  })

  await createContract(ctx, {
    name: '글마루 2024 영구', vendor: '글마루소프트', cycle: 'ONETIME',
    amount: '1200000', currency: 'KRW',
    startDate: '2026-03-01', endDate: '2027-02-28',
    renewDate: null, autoRenew: false, softwareIds: [gm],
  })

  // ── 플랜과 계정 ──────────────────────────────────────
  // 좌석 막대의 다섯 단계와 "상한 없음" 을 한 화면에서 보려면 여러 모양이 필요하다.
  const people = await Promise.all([
    person('han@example.com', '한지우'),
    person('seo@example.com', '서민재'),
    person('oh@example.com', '오하늘'),
    person('yun@example.com', '윤도현'),
    person('kang@example.com', '강태희'),
  ])

  if ((await prisma.licensePlan.count()) === 0) {
    const sketchlineFull = await createPlan(ctx, {
      softwareId: sketchline, name: '풀 시트', seatTotal: 5, unitPrice: '66000', currency: 'KRW',
    })
    // 뷰어는 좌석을 세지 않는다. 상한이 없어 막대를 그리지 않는다.
    const sketchlineViewer = await createPlan(ctx, {
      softwareId: sketchline, name: '뷰어', seatTotal: null, unitPrice: null, currency: null,
    })
    const docuE3 = await createPlan(ctx, {
      softwareId: docu, name: 'E3', seatTotal: 4, unitPrice: '37000', currency: 'KRW',
    })
    const pixelwavePlan = await createPlan(ctx, {
      softwareId: pixelwave, name: '올 앱', seatTotal: 2, unitPrice: '80000', currency: 'KRW',
    })

    // 풀 시트 4/5 — 80% 구간
    for (const p of people.slice(0, 4)) {
      await assignAccount(ctx, {
        softwareId: sketchline, planId: sketchlineFull.id, personId: p,
        isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId: null,
      })
    }
    // 뷰어 둘 — 좌석을 세지 않는다
    for (const p of people.slice(0, 2)) {
      await assignAccount(ctx, {
        softwareId: sketchline, planId: sketchlineViewer.id, personId: p,
        isAdmin: false, consumesSeat: false, isShared: false, sharedAccountResponsibleId: null, loginId: null,
      })
    }
    // E3 4/4 — 꽉 찼다
    for (const p of people.slice(0, 4)) {
      await assignAccount(ctx, {
        softwareId: docu, planId: docuE3.id, personId: p,
        isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId: null,
      })
    }
    // 올 앱 3/2 — 상한을 넘겼다. 경고하고 허용한다 (03-flows 10)
    for (const p of people.slice(0, 3)) {
      await assignAccount(ctx, {
        softwareId: pixelwave, planId: pixelwavePlan.id, personId: p,
        isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId: null,
      })
    }
    // 좌석을 차지하지 않는 관리 전용 계정
    await assignAccount(ctx, {
      softwareId: docu, planId: null, personId: people[0]!,
      isAdmin: true, consumesSeat: false, isShared: false, sharedAccountResponsibleId: null, loginId: 'docu-admin',
    })
    // 공용계정 — 책임자와 접근 가능자 명단이 함께 있어야 한다
    await assignAccount(ctx, {
      softwareId: gm, planId: null, personId: null,
      isAdmin: true, consumesSeat: false, isShared: true,
      sharedAccountResponsibleId: people[1]!, loginId: 'gm-license',
      access: [people[1]!, people[2]!],
    })
  }

  /**
   * ── 경계 사례 ─────────────────────────────────────────
   * 4-D 리뷰가 찾은 결함은 **전부 여기 없던 상태**에서 드러났다.
   * 0석 플랜·해지된 계약·환불·퇴사자·거대 금액을 시드가 만들지 않으면
   * "스크린샷으로 확인했다" 가 그 경로를 한 번도 보지 않았다는 뜻이 된다.
   */
  if ((await prisma.contract.count({ where: { terminatedAt: { not: null } } })) === 0) {
    // 좌석 상한 0 인데 한 명이 쓰는 플랜 — 막대가 초과 색이어야 한다
    const zero = await createPlan(ctx, {
      softwareId: gm, name: '0석 임시', seatTotal: 0, unitPrice: null, currency: null,
    })
    await assignAccount(ctx, {
      softwareId: gm, planId: zero.id, personId: people[4]!,
      isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId: null,
    })

    // 해지한 계약 — 현황에 "해지 날짜" 가 떠야 한다
    const ended = await createContract(ctx, {
      name: '지난 유지보수', vendor: '옛 업체', cycle: 'ANNUAL',
      amount: '2400000', currency: 'KRW',
      startDate: day(-300), endDate: day(60),
      renewDate: null, autoRenew: false, softwareIds: [gm],
    })
    await terminateContract(ctx, { id: ended.id, version: 0, on: day(-30) })

    // 환불 — 그 달 실지출이 음수가 되어야 한다
    const refunded = await createContract(ctx, {
      name: '환불 있는 계약', vendor: '벤더', cycle: 'ANNUAL',
      amount: '1200000', currency: 'KRW',
      startDate: day(-60), endDate: day(300),
      renewDate: null, autoRenew: false, softwareIds: [notewell],
    })
    await createPayment(ctx, {
      contractId: refunded.id, paidAt: day(-2),
      amountForeign: null, currency: null, fxRate: null, fxSource: null,
      amountKrw: '-500000', note: '전액 환불', period: null,
    })

    // 거대 금액 — 12자리가 자릿수를 잃지 않는지
    await createContract(ctx, {
      name: '대형 구축', vendor: 'SI', cycle: 'ONETIME',
      amount: '999999999999', currency: 'KRW',
      startDate: day(-30), endDate: day(335),
      renewDate: null, autoRenew: false, softwareIds: [docu],
    })

    // 퇴사자 — 회수 대기에 올라와야 한다
    const left = await prisma.person.findUniqueOrThrow({ where: { id: people[4]! } })
    await changePersonStatus(ctx, { id: left.id, version: left.version, status: 'LEFT' })
  }

  console.log(
    '계약', await prisma.contract.count(),
    '· 월 환산', await prisma.costAccrual.count(),
    '· 결제', await prisma.payment.count(),
    '· 플랜', await prisma.licensePlan.count(),
    '· 계정', await prisma.softwareAccount.count(),
  )
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
