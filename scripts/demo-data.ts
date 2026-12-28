/**
 * 화면을 눌러보기 위한 예시 데이터(05-operations "검증 환경 — 예시 데이터").
 *
 * - **service 를 거쳐 넣는다** — 월 환산 · 자산번호 · 등급 상속 · 이력이 service 에 있고, 손으로 넣으면
 *   화면이 실제와 다른 숫자를 보게 된다.
 * - **가짜만** — 사람은 지어낸 이름과 `example.com`, 회사 · 제품 · 제조사도 지어낸 이름이다(03-decisions 13-150).
 * - **여러 번 돌아도 된다** — 배포마다 시드가 부른다. 이미 있는 것은 이름 · 메일 · 코드 · 시리얼로 찾아 건너뛴다.
 *
 * 부르는 곳 — `prisma/seed.ts`(Vercel 이고 `DEMO_DATA=1` 일 때만), `scripts/seed-demo-cost.ts`(로컬에서 손으로).
 */
import { prisma } from '../core/infra/db'
import { roleCtx } from '../core/domain/auth/ctx'
import { dayOf, kstToday } from '../core/domain/day'
import { assignAccount, createPlan, createSoftware } from '../modules/account/service'
import { changePersonStatus, createJobRole, createOrg, createPerson } from '../modules/directory/service'
import { createAttrDefsFromTemplate, createClass } from '../modules/classification/service'
import { registerAsset, runAction } from '../modules/lifecycle/service'
import { createContract, createPayment, terminateContract, updateAssetPurchase } from '../modules/cost/service'
import { fillFxRates } from '../core/app/fx/koreaexim'

// 예시 데이터를 넣는 사람 — 최고 관리자로 넣는다. 이력에는 수행자 'seed' 로 남는다.
const ctx = roleCtx('seed', 'SUPERADMIN')

function day(n: number): string {
  const d = new Date(`${kstToday()}T00:00:00.000Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return dayOf(d)!
}

// ── 조직 · 직무 · 사람 ────────────────────────────────────

async function org(name: string, parentId: string | null): Promise<string> {
  const found = await prisma.org.findFirst({ where: { name, parentId } })
  if (found) return found.id
  return (await createOrg(ctx, { parentId, name })).id
}

async function jobRole(name: string, c: 1 | 2 | 3, i: 1 | 2 | 3, a: 1 | 2 | 3): Promise<string> {
  const found = await prisma.jobRole.findFirst({ where: { name } })
  if (found) return found.id
  await createJobRole(ctx, { name, cia: { c, i, a } })
  return (await prisma.jobRole.findFirstOrThrow({ where: { name } })).id
}

/** 사람이 있어야 계정 · 자산을 붙인다. 이미 있으면 그대로 쓴다. */
async function person(email: string, name: string, orgId: string | null = null, jobRoleId: string | null = null, title: string | null = null) {
  const found = await prisma.person.findUnique({ where: { email } })
  if (found) return found.id
  return (await createPerson(ctx, { email, name, orgId, jobRoleId, title })).id
}

type People = Record<'han' | 'seo' | 'oh' | 'yun' | 'kang' | 'min' | 'jung' | 'cha' | 'baek' | 'song' | 'lim' | 'moon', string>

async function seedDirectory(): Promise<People> {
  const root = await org('예시 회사', null)
  const ops = await org('경영지원팀', root)
  const dev = await org('개발팀', root)
  const design = await org('디자인팀', root)
  const sales = await org('영업팀', root)
  const platform = await org('플랫폼 파트', dev)

  const admin = await jobRole('경영지원', 3, 2, 2)
  const engineer = await jobRole('개발자', 2, 3, 2)
  const designer = await jobRole('디자이너', 2, 2, 1)
  const seller = await jobRole('영업 담당', 1, 1, 1)

  return {
    han: await person('han@example.com', '한지우', ops, admin, '팀장'),
    seo: await person('seo@example.com', '서민재', ops, admin, '매니저'),
    oh: await person('oh@example.com', '오하늘', dev, engineer, '팀장'),
    yun: await person('yun@example.com', '윤도현', platform, engineer, '시니어'),
    kang: await person('kang@example.com', '강태희', design, designer, '디자이너'),
    min: await person('min@example.com', '민서윤', platform, engineer, '주니어'),
    jung: await person('jung@example.com', '정우진', dev, engineer, '시니어'),
    cha: await person('cha@example.com', '차예린', design, designer, '팀장'),
    baek: await person('baek@example.com', '백승호', sales, seller, '팀장'),
    song: await person('song@example.com', '송하은', sales, seller, '매니저'),
    lim: await person('lim@example.com', '임재원', dev, engineer, '인턴'),
    moon: await person('moon@example.com', '문지아', ops, admin, '매니저'),
  }
}

// ── 분류 · 자산 ──────────────────────────────────────────

async function klass(name: string, code: string, parentId: string | null, life: number | null, template?: { name: string; keys: string[] }) {
  const found = await prisma.classification.findUnique({ where: { code } })
  if (found) return found.id
  const made = await createClass(ctx, { parentId, name, code, usefulLifeYears: life })
  if (template) await createAttrDefsFromTemplate(ctx, { classId: made.id, template: template.name, keys: template.keys })
  return made.id
}

type AssetSeed = {
  serial: string; name: string; classId: string; model: string; attrs: Record<string, unknown>
  purchasedAt: string; price: string; warrantyUntil: string | null; eolUntil?: string | null
  /** 등록 뒤 할 일 — 순서대로 */
  then?: ('ASSIGN' | 'RETURN' | 'REPAIR_IN' | 'DISPOSE')[]
  holder?: string
}

async function asset(a: AssetSeed) {
  if (await prisma.asset.findFirst({ where: { serial: a.serial }, select: { id: true } })) return
  const { id } = await registerAsset(ctx, {
    name: a.name, serial: a.serial, classId: a.classId, attrs: a.attrs, model: a.model,
    osProduct: null, osRelease: null, osEdition: null,
    warrantyUntil: a.warrantyUntil, eolUntil: a.eolUntil ?? null,
    extra: { cost: { purchasedAt: a.purchasedAt } },
  })
  const v = await prisma.asset.findUniqueOrThrow({ where: { id }, select: { version: true } })
  await updateAssetPurchase(ctx, { assetId: id, version: v.version, purchasePrice: a.price, purchasedAt: a.purchasedAt })
  for (const step of a.then ?? []) {
    if (step === 'ASSIGN') await runAction(ctx, { id, action: 'ASSIGN', holderId: a.holder })
    else if (step === 'DISPOSE') {
      const row = await prisma.asset.findUniqueOrThrow({ where: { id }, select: { assetNo: true, serial: true } })
      await runAction(ctx, { id, action: 'DISPOSE', confirmAssetNo: row.assetNo, confirmSerial: row.serial, reason: '메인보드 고장 — 수리비가 잔존가를 넘음' })
    } else await runAction(ctx, { id, action: step })
  }
}

async function seedAssets(p: People) {
  const root = await klass('IT 장비', 'ITE', null, null)
  const nb = await klass('노트북', 'NB', root, 4, {
    name: '노트북 · 데스크톱', keys: ['maker', 'cpu', 'ram', 'storage', 'mdm', 'disk_enc', 'purchase_vendor'],
  })
  const mon = await klass('모니터', 'MON', root, 5, { name: '모니터', keys: ['maker', 'screen_inch', 'resolution'] })
  const mob = await klass('모바일', 'MOB', root, 3, { name: '모바일', keys: ['maker', 'storage', 'mdm'] })
  const svr = await klass('서버 · 네트워크', 'SVR', root, 5, {
    name: '서버 · 네트워크', keys: ['maker', 'install_location', 'rack', 'firmware'],
  })

  const laptop = (maker: string, cpu: string, ram: string, storage: string) =>
    ({ maker, cpu, ram, storage, mdm: true, disk_enc: true, purchase_vendor: '예시 유통' })

  const list: AssetSeed[] = [
    // 노트북 — 대부분 사용 중, 재고 · 수리 · 초기화 필요 · 폐기를 하나씩
    { serial: 'EX-NB-0001', name: '개발용 노트북', classId: nb, model: 'Lumabook Pro 14', attrs: laptop('Lumatech', 'L3 Pro', '32 GB', '1 TB'), purchasedAt: day(-700), price: '3290000', warrantyUntil: day(25), then: ['ASSIGN'], holder: p.oh },
    { serial: 'EX-NB-0002', name: '개발용 노트북', classId: nb, model: 'Lumabook Pro 14', attrs: laptop('Lumatech', 'L3 Pro', '32 GB', '1 TB'), purchasedAt: day(-520), price: '3290000', warrantyUntil: day(210), then: ['ASSIGN'], holder: p.yun },
    { serial: 'EX-NB-0003', name: '개발용 노트북', classId: nb, model: 'Lumabook Pro 16', attrs: laptop('Lumatech', 'L3 Max', '64 GB', '2 TB'), purchasedAt: day(-200), price: '4890000', warrantyUntil: day(530), then: ['ASSIGN'], holder: p.jung },
    { serial: 'EX-NB-0004', name: '개발용 노트북', classId: nb, model: 'Orbis Slim 14', attrs: laptop('Orbis', 'R7 8840', '16 GB', '512 GB'), purchasedAt: day(-90), price: '1890000', warrantyUntil: day(640), then: ['ASSIGN'], holder: p.min },
    { serial: 'EX-NB-0005', name: '디자인용 노트북', classId: nb, model: 'Lumabook Pro 16', attrs: laptop('Lumatech', 'L3 Max', '64 GB', '1 TB'), purchasedAt: day(-410), price: '4590000', warrantyUntil: day(320), then: ['ASSIGN'], holder: p.cha },
    { serial: 'EX-NB-0006', name: '디자인용 노트북', classId: nb, model: 'Lumabook Pro 14', attrs: laptop('Lumatech', 'L3 Pro', '32 GB', '1 TB'), purchasedAt: day(-150), price: '3290000', warrantyUntil: day(580), then: ['ASSIGN'], holder: p.kang },
    { serial: 'EX-NB-0007', name: '사무용 노트북', classId: nb, model: 'Orbis Air 13', attrs: laptop('Orbis', 'U5 135', '16 GB', '512 GB'), purchasedAt: day(-1300), price: '1390000', warrantyUntil: day(-500), eolUntil: day(45), then: ['ASSIGN'], holder: p.han },
    { serial: 'EX-NB-0008', name: '사무용 노트북', classId: nb, model: 'Orbis Air 13', attrs: laptop('Orbis', 'U5 135', '16 GB', '512 GB'), purchasedAt: day(-600), price: '1390000', warrantyUntil: day(130), then: ['ASSIGN'], holder: p.seo },
    { serial: 'EX-NB-0009', name: '영업용 노트북', classId: nb, model: 'Orbis Air 13', attrs: laptop('Orbis', 'U5 135', '16 GB', '256 GB'), purchasedAt: day(-330), price: '1290000', warrantyUntil: day(400), then: ['ASSIGN'], holder: p.baek },
    { serial: 'EX-NB-0010', name: '영업용 노트북', classId: nb, model: 'Orbis Air 13', attrs: laptop('Orbis', 'U5 135', '16 GB', '256 GB'), purchasedAt: day(-330), price: '1290000', warrantyUntil: day(400), then: ['ASSIGN'], holder: p.song },
    { serial: 'EX-NB-0011', name: '예비 노트북', classId: nb, model: 'Orbis Slim 14', attrs: laptop('Orbis', 'R7 8840', '16 GB', '512 GB'), purchasedAt: day(-40), price: '1890000', warrantyUntil: day(690) },
    { serial: 'EX-NB-0012', name: '인턴 노트북', classId: nb, model: 'Orbis Air 13', attrs: laptop('Orbis', 'U5 135', '16 GB', '512 GB'), purchasedAt: day(-800), price: '1390000', warrantyUntil: day(-70), then: ['ASSIGN', 'RETURN'], holder: p.lim },
    { serial: 'EX-NB-0013', name: '개발용 노트북', classId: nb, model: 'Lumabook Pro 14', attrs: laptop('Lumatech', 'L2 Pro', '16 GB', '512 GB'), purchasedAt: day(-900), price: '2990000', warrantyUntil: day(-170), then: ['REPAIR_IN'] },
    { serial: 'EX-NB-0014', name: '사무용 노트북', classId: nb, model: 'Orbis Air 13', attrs: laptop('Orbis', 'U3 100', '8 GB', '256 GB'), purchasedAt: day(-1600), price: '990000', warrantyUntil: day(-800), then: ['DISPOSE'] },
    // 모니터
    { serial: 'EX-MON-0001', name: '27인치 모니터', classId: mon, model: 'Viewline 27Q', attrs: { maker: 'Viewline', screen_inch: 27, resolution: 'QHD' }, purchasedAt: day(-500), price: '420000', warrantyUntil: day(230), then: ['ASSIGN'], holder: p.oh },
    { serial: 'EX-MON-0002', name: '27인치 모니터', classId: mon, model: 'Viewline 27Q', attrs: { maker: 'Viewline', screen_inch: 27, resolution: 'QHD' }, purchasedAt: day(-500), price: '420000', warrantyUntil: day(230), then: ['ASSIGN'], holder: p.yun },
    { serial: 'EX-MON-0003', name: '32인치 모니터', classId: mon, model: 'Viewline 32U', attrs: { maker: 'Viewline', screen_inch: 32, resolution: '4K' }, purchasedAt: day(-260), price: '890000', warrantyUntil: day(470), then: ['ASSIGN'], holder: p.cha },
    { serial: 'EX-MON-0004', name: '27인치 모니터', classId: mon, model: 'Viewline 27Q', attrs: { maker: 'Viewline', screen_inch: 27, resolution: 'QHD' }, purchasedAt: day(-60), price: '420000', warrantyUntil: day(670) },
    // 모바일
    { serial: 'EX-MOB-0001', name: '테스트용 휴대폰', classId: mob, model: 'Nexa Phone 9', attrs: { maker: 'Nexacore', storage: '256 GB', mdm: true }, purchasedAt: day(-180), price: '1150000', warrantyUntil: day(185), then: ['ASSIGN'], holder: p.jung },
    { serial: 'EX-MOB-0002', name: '영업용 태블릿', classId: mob, model: 'Nexa Tab 11', attrs: { maker: 'Nexacore', storage: '128 GB', mdm: true }, purchasedAt: day(-380), price: '780000', warrantyUntil: day(12), then: ['ASSIGN'], holder: p.baek },
    // 서버 · 네트워크
    { serial: 'EX-SVR-0001', name: '사내 파일 서버', classId: svr, model: 'Stackbay NAS 4', attrs: { maker: 'Stackbay', install_location: '본사 전산실', rack: 'R1-U10', firmware: '7.2.1' }, purchasedAt: day(-1100), price: '2600000', warrantyUntil: day(-35), eolUntil: day(160) },
    { serial: 'EX-SVR-0002', name: '사무실 방화벽', classId: svr, model: 'Gatewall 300', attrs: { maker: 'Gatewall', install_location: '본사 전산실', rack: 'R1-U02', firmware: '9.4.0' }, purchasedAt: day(-450), price: '3400000', warrantyUntil: day(280) },
    { serial: 'EX-SVR-0003', name: '사무실 스위치', classId: svr, model: 'Linkra 24P', attrs: { maker: 'Linkra', install_location: '본사 전산실', rack: 'R1-U04', firmware: '3.1.8' }, purchasedAt: day(-450), price: '980000', warrantyUntil: day(280) },
  ]
  for (const a of list) await asset(a)
}

// ── 소프트웨어 · 계약 · 계정 ─────────────────────────────

async function software(name: string, type: 'SAAS' | 'PACKAGE', vendor: string) {
  const found = await prisma.software.findUnique({ where: { name } })
  if (found) return found.id
  return (await createSoftware(ctx, { name, vendor, type, note: null })).id
}

const hasContract = async (name: string) => (await prisma.contract.count({ where: { name } })) > 0
const hasPlan = async (softwareId: string, name: string) => (await prisma.licensePlan.count({ where: { softwareId, name } })) > 0

/**
 * 앞서 시드가 넣던 **가짜 고시 줄**의 값 — 실제 기관 이름(한국수출입은행 매매기준율)을 달고 배포마다 "어제" 자로 쌓였다(리뷰 R-187).
 * 실제 고시는 소수 둘째 자리까지라(`1,466.67`) 이 값(여섯째 자리)과 출처가 함께 맞는 줄은 그 시드가 넣은 것뿐이다.
 */
const FAKE_FX_RATE = '1466.666667'

/**
 * 예시 데이터의 환율 — **실제 고시만** 쓴다(03-decisions 13-248).
 * ① 예전 시드가 넣은 가짜 고시 줄을 지운다 — 남겨 두면 그 날짜에 실제 고시가 들어갈 수 없고(있는 날짜는 덮지 않는다) 화면이 가짜 환율을 실제 출처로 보인다.
 *    그 줄로 이미 환산해 저장한 계약 · 결제의 환율은 그대로다(적용한 환율은 계약에 따로 남는다).
 * ② `KOREAEXIM_API_KEY` 가 있으면 지난 7일의 빈 날을 실제로 받는다(`fillFxRates` — 운영의 매일 작업과 같은 함수). 검증 환경은 스케줄러가
 *    돌지 않으므로 배포가 그 자리를 대신한다. 못 받아도 예시 데이터의 나머지는 이어진다.
 * 돌려주는 값 — 7일 안에 USD 고시가 있는가(자동 적용 예시 계약을 만들 수 있는가).
 */
async function seedFx(): Promise<boolean> {
  const removed = await prisma.fxRate.deleteMany({ where: { rate: FAKE_FX_RATE as unknown as never, source: '한국수출입은행 매매기준율' } })
  if (removed.count > 0) console.log(`예전 시드가 넣은 가짜 고시 줄 ${removed.count}건을 지웠습니다.`)
  if (process.env.KOREAEXIM_API_KEY) {
    try {
      const r = await fillFxRates()
      console.log(`실제 고시 환율 ${r.saved}건을 받았습니다${r.filled.length ? `(${r.filled.join(', ')})` : ''}.`)
    } catch (e) {
      // 인증키가 들어갈 수 있는 요청 주소는 오류 문구에 없다(collectFxRates 가 새로 만든 문구)
      console.error('실제 고시 환율을 받지 못했습니다. 예시 데이터의 나머지는 이어집니다.', e instanceof Error ? e.message : e)
    }
  } else {
    console.log('KOREAEXIM_API_KEY 가 없어 실제 고시 환율을 받지 않았습니다.')
  }
  const recent = await prisma.fxRate.count({ where: { currency: 'USD', date: { gte: new Date(`${day(-7)}T00:00:00.000Z`) } } })
  return recent > 0
}

async function seedCost(p: People) {
  const sketchline = await software('Sketchline', 'SAAS', 'Sketchline Inc.')
  const docu = await software('Docuworks', 'SAAS', 'Docuworks Corp.')
  const pixelwave = await software('Pixelwave Studio', 'SAAS', 'Pixelwave Inc.')
  const talkbase = await software('Talkbase', 'SAAS', 'Talkbase Labs')
  const gm = await software('글마루 2024', 'PACKAGE', '글마루소프트')
  const notewell = await software('Notewell', 'SAAS', 'Notewell Labs')

  // 환율은 지어내지 않는다 — 실제 고시를 받거나, 못 받으면 자동 적용 예시를 건너뛴다(03-decisions 13-248, 리뷰 R-187)
  const fxReady = await seedFx()

  if (!(await hasContract('Sketchline 조직 연간'))) {
    const soon = await createContract(ctx, {
      name: 'Sketchline 조직 연간', vendor: 'Sketchline Inc.', cycle: 'ANNUAL',
      amount: '3960000', currency: 'KRW',
      startDate: day(-347), endDate: day(18),
      renewDate: null, autoRenew: true, softwareIds: [sketchline],
    })
    await createPayment(ctx, {
      contractId: soon.id, paidAt: day(-343),
      amountForeign: null, currency: null, fxRate: null, fxSource: null,
      amountKrw: '3960000', note: '연납', period: null,
    })
  }

  if (!(await hasContract('Docuworks E3'))) {
    const docuworks = await createContract(ctx, {
      name: 'Docuworks E3', vendor: 'Docuworks Corp.', cycle: 'MONTHLY',
      amount: '1850000', currency: 'KRW',
      startDate: day(-200), endDate: day(120),
      renewDate: null, autoRenew: true, softwareIds: [docu],
    })
    // 최근 석 달치 결제. 기본 기간(최근 6달)에 실제 지출이 보여야 화면을 읽을 수 있다.
    for (const back of [0, 1, 2]) {
      await createPayment(ctx, {
        contractId: docuworks.id, paidAt: day(-back * 30 - 3),
        amountForeign: null, currency: null, fxRate: null, fxSource: null,
        amountKrw: '1850000', note: `${back === 0 ? '이번' : `${back}달 전`} 청구분`, period: null,
      })
    }
  }

  if (!(await hasContract('Talkbase 비즈니스 월간'))) {
    const tb = await createContract(ctx, {
      name: 'Talkbase 비즈니스 월간', vendor: 'Talkbase Labs', cycle: 'MONTHLY',
      amount: '96', currency: 'USD',
      fxAuto: false, fxRate: '1345.20', fxSource: '카드 청구 환율',
      startDate: day(-150), endDate: day(215),
      renewDate: null, autoRenew: true, softwareIds: [talkbase],
    })
    for (const back of [0, 1]) {
      await createPayment(ctx, {
        contractId: tb.id, paidAt: day(-back * 30 - 5),
        amountForeign: '96', currency: 'USD', fxRate: '1345.20', fxSource: '카드 청구 환율',
        amountKrw: '129139', note: null, period: null,
      })
    }
  }

  // 외화 + 수기 환율. 갱신일이 이미 지나 "지남" 으로 올라와야 한다.
  if (!(await hasContract('Pixelwave Studio 5석'))) {
    await createContract(ctx, {
      name: 'Pixelwave Studio 5석', vendor: 'Pixelwave Inc.', cycle: 'ANNUAL',
      amount: '2700', currency: 'USD',
      fxAuto: false, fxRate: '1466.666667', fxSource: '계약 당시 전표 환율',
      startDate: day(-377), endDate: day(-12),
      renewDate: null, autoRenew: false, softwareIds: [pixelwave],
    })
  }

  // 외화 + 자동 적용. 기준일이 오늘이라 7일 안의 가장 최근 실제 고시를 가져온다. 고시가 없으면 저장이 막히므로 건너뛴다.
  if (!fxReady) {
    console.log('7일 안의 USD 고시가 없어 자동 적용 예시 계약(Notewell 팀 연간)을 건너뜁니다.')
  } else if (!(await hasContract('Notewell 팀 연간'))) {
    await createContract(ctx, {
      name: 'Notewell 팀 연간', vendor: 'Notewell Labs', cycle: 'ANNUAL',
      amount: '1200', currency: 'USD',
      startDate: day(0), endDate: day(364),
      renewDate: null, autoRenew: true, softwareIds: [notewell],
    })
  }

  if (!(await hasContract('글마루 2024 영구'))) {
    await createContract(ctx, {
      name: '글마루 2024 영구', vendor: '글마루소프트', cycle: 'ONETIME',
      amount: '1200000', currency: 'KRW',
      startDate: day(-280), endDate: day(85),
      renewDate: null, autoRenew: false, softwareIds: [gm],
    })
  }

  // ── 플랜과 계정 ──────────────────────────────────────
  // 좌석 막대의 다섯 단계와 "상한 없음" 을 한 화면에서 보려면 여러 모양이 필요하다.
  const four = [p.han, p.seo, p.oh, p.yun]
  if (!(await hasPlan(sketchline, '풀 시트'))) {
    const full = await createPlan(ctx, { softwareId: sketchline, name: '풀 시트', seatTotal: 5, unitPrice: '66000', currency: 'KRW' })
    const viewer = await createPlan(ctx, { softwareId: sketchline, name: '뷰어', seatTotal: null, unitPrice: null, currency: null })
    // 풀 시트 4/5 — 80% 구간
    for (const id of [p.cha, p.kang, p.oh, p.yun]) {
      await assignAccount(ctx, {
        softwareId: sketchline, planId: full.id, personId: id,
        isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId: null,
      })
    }
    // 뷰어 둘 — 좌석을 세지 않는다
    for (const id of [p.han, p.baek]) {
      await assignAccount(ctx, {
        softwareId: sketchline, planId: viewer.id, personId: id,
        isAdmin: false, consumesSeat: false, isShared: false, sharedAccountResponsibleId: null, loginId: null,
      })
    }
  }
  if (!(await hasPlan(docu, 'E3'))) {
    const e3 = await createPlan(ctx, { softwareId: docu, name: 'E3', seatTotal: 4, unitPrice: '37000', currency: 'KRW' })
    // E3 4/4 — 꽉 찼다
    for (const id of four) {
      await assignAccount(ctx, {
        softwareId: docu, planId: e3.id, personId: id,
        isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId: null,
      })
    }
    // 좌석을 차지하지 않는 관리 전용 계정
    await assignAccount(ctx, {
      softwareId: docu, planId: null, personId: p.han,
      isAdmin: true, consumesSeat: false, isShared: false, sharedAccountResponsibleId: null, loginId: 'docuworks-admin',
    })
  }
  if (!(await hasPlan(pixelwave, '올 앱'))) {
    const all = await createPlan(ctx, { softwareId: pixelwave, name: '올 앱', seatTotal: 4, unitPrice: '80000', currency: 'KRW' })
    // 올 앱 3/4 — 75% 구간. 상한을 넘는 할당은 막힌다
    for (const id of [p.cha, p.kang, p.yun]) {
      await assignAccount(ctx, {
        softwareId: pixelwave, planId: all.id, personId: id,
        isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId: null,
      })
    }
  }
  if (!(await hasPlan(talkbase, '비즈니스'))) {
    const biz = await createPlan(ctx, { softwareId: talkbase, name: '비즈니스', seatTotal: 15, unitPrice: '9000', currency: 'KRW' })
    for (const id of Object.values(p)) {
      await assignAccount(ctx, {
        softwareId: talkbase, planId: biz.id, personId: id,
        isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId: null,
      })
    }
    // 좌석을 차지하지 않는 관리 전용 계정 — 그룹웨어 최고 관리자
    await assignAccount(ctx, {
      softwareId: talkbase, planId: null, personId: p.seo,
      isAdmin: true, consumesSeat: false, isShared: false, sharedAccountResponsibleId: null, loginId: '그룹웨어 최고 관리자',
    })
  }
  // 공용계정은 넣지 않는다 — 책임자가 로그인 계정과 이어진 임직원이어야 하는데(03-flows 21) 예시 사람에게는 로그인 계정이 없다

  /**
   * ── 경계 사례 ─────────────────────────────────────────
   * 4-D 리뷰가 찾은 결함은 **전부 여기 없던 상태**에서 드러났다.
   * 0석 플랜·해지된 계약·환불·퇴사자·거대 금액을 시드가 만들지 않으면
   * "스크린샷으로 확인했다" 가 그 경로를 한 번도 보지 않았다는 뜻이 된다.
   */
  if (!(await hasContract('지난 유지보수'))) {
    // 좌석 상한 0 인 플랜 — 상한을 넘는 할당은 막히므로 빈 플랜으로만 둔다
    if (!(await hasPlan(gm, '0석 임시'))) {
      await createPlan(ctx, { softwareId: gm, name: '0석 임시', seatTotal: 0, unitPrice: null, currency: null })
    }

    // 해지한 계약 — 현황에 "해지 날짜" 가 떠야 한다
    const ended = await createContract(ctx, {
      name: '지난 유지보수', vendor: '예시 유지보수', cycle: 'ANNUAL',
      amount: '2400000', currency: 'KRW',
      startDate: day(-300), endDate: day(60),
      renewDate: null, autoRenew: false, softwareIds: [gm],
    })
    await terminateContract(ctx, { id: ended.id, version: 0, on: day(-30) })

    // 환불 — 그 달 실지출이 음수가 되어야 한다
    const refunded = await createContract(ctx, {
      name: '환불 있는 계약', vendor: '예시 벤더', cycle: 'ANNUAL',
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
      name: '대형 구축', vendor: '예시 SI', cycle: 'ONETIME',
      amount: '999999999999', currency: 'KRW',
      startDate: day(-30), endDate: day(335),
      renewDate: null, autoRenew: false, softwareIds: [docu],
    })
  }

  // 퇴사자 — 회수 대기에 올라와야 한다(계정 · 자산을 붙인 뒤에 바꾼다)
  const left = await prisma.person.findUniqueOrThrow({ where: { id: p.lim } })
  if (left.status !== 'LEFT') await changePersonStatus(ctx, { id: left.id, version: left.version, status: 'LEFT' })
}

/** 예시 데이터 전부. 순서가 뜻이 있다 — 사람 → 자산(할당) → 소프트웨어 · 계약 · 계정 → 퇴사 처리 */
export async function seedDemoData(): Promise<void> {
  const people = await seedDirectory()
  await seedAssets(people)
  await seedCost(people)
  console.log(
    '예시 데이터 —',
    '사람', await prisma.person.count(),
    '· 자산', await prisma.asset.count(),
    '· 계약', await prisma.contract.count(),
    '· 결제', await prisma.payment.count(),
    '· 플랜', await prisma.licensePlan.count(),
    '· 계정', await prisma.softwareAccount.count(),
  )
}
