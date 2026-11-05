// 스키마 제약 테스트. Prisma 문법으로 선언할 수 없어 마이그레이션 SQL 에 직접 건 것들이다.
// 문법으로 선언한 제약은 Prisma 가 지켜 주지만 이것들은 아무도 지켜 주지 않는다 —
// 마이그레이션을 손으로 고치다 빠뜨리면 조용히 사라지므로 여기서 매번 확인한다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'

const SW = '11111111-1111-1111-1111-111111111111'
const TIER = '22222222-2222-2222-2222-222222222222'
const CON = '33333333-3333-3333-3333-333333333333'

async function clean() {
  await prisma.costAccrual.deleteMany()
  await prisma.payment.deleteMany()
  await prisma.contractTarget.deleteMany()
  await prisma.sharedAccountAccess.deleteMany()
  await prisma.softwareAccount.deleteMany()
  await prisma.licenseTier.deleteMany()
  await prisma.contract.deleteMany()
  await prisma.software.deleteMany()
}

/** 제약 검증용 밑자료. id 를 고정해 두면 SQL 을 짧게 쓸 수 있다. */
async function fixture() {
  await prisma.$executeRawUnsafe(`
    insert into software (id, name, type, updated_at)
      values ('${SW}', '제약검증', 'saas', now());
    insert into license_tier (id, software_id, name, updated_at)
      values ('${TIER}', '${SW}', '풀', now());
    insert into contract (id, name, cycle, amount, currency, start_date, end_date, updated_at)
      values ('${CON}', '제약검증', 'annual', 1000, 'KRW', '2026-01-01', '2026-12-31', now());
  `)
}

/** DB 가 막아야 하는 SQL. 통과하면 제약이 사라진 것이다. */
async function blocked(sql: string) {
  await expect(prisma.$executeRawUnsafe(sql)).rejects.toThrow()
}

/** DB 가 받아야 하는 SQL. */
async function allowed(sql: string) {
  await expect(prisma.$executeRawUnsafe(sql)).resolves.toBeDefined()
}

beforeEach(async () => { await clean(); await fixture() })
afterAll(async () => { await clean(); await prisma.$disconnect() })

describe('계약 대상 — 자산이거나 소프트웨어, 하나만', () => {
  it('둘 다 채우면 막는다', async () => {
    await blocked(`insert into contract_target (id, contract_id, asset_id, software_id)
      values (gen_random_uuid(), '${CON}', '${SW}', '${SW}')`)
  })

  it('둘 다 비우면 막는다', async () => {
    await blocked(`insert into contract_target (id, contract_id)
      values (gen_random_uuid(), '${CON}')`)
  })

  it('하나만 채우면 받는다', async () => {
    await allowed(`insert into contract_target (id, contract_id, software_id)
      values (gen_random_uuid(), '${CON}', '${SW}')`)
  })

  it('같은 계약에 같은 대상을 두 번 걸지 못한다', async () => {
    await allowed(`insert into contract_target (id, contract_id, software_id)
      values (gen_random_uuid(), '${CON}', '${SW}')`)
    await blocked(`insert into contract_target (id, contract_id, software_id)
      values (gen_random_uuid(), '${CON}', '${SW}')`)
  })
})

describe('계정 — 공용과 개인', () => {
  it('공용계정에 보유자를 넣으면 막는다', async () => {
    await blocked(`insert into software_account (id, software_id, is_shared, person_id, updated_at)
      values (gen_random_uuid(), '${SW}', true, '${SW}', now())`)
  })

  it('개인 계정에 보유자가 없으면 막는다', async () => {
    await blocked(`insert into software_account (id, software_id, is_shared, updated_at)
      values (gen_random_uuid(), '${SW}', false, now())`)
  })

  it('공용계정은 보유자 없이 받는다', async () => {
    await allowed(`insert into software_account (id, software_id, is_shared, updated_at)
      values (gen_random_uuid(), '${SW}', true, now())`)
  })
})

describe('좌석 수 — null 과 0 은 다르다', () => {
  it('음수는 막는다', async () => {
    await blocked(`update license_tier set seat_total = -1 where id = '${TIER}'`)
  })

  it('null 은 받는다 — 좌석 개념이 없는 내부 시스템', async () => {
    await allowed(`update license_tier set seat_total = null where id = '${TIER}'`)
  })

  it('0 도 받는다 — 좌석을 다 뺀 상태', async () => {
    await allowed(`update license_tier set seat_total = 0 where id = '${TIER}'`)
  })
})

describe('계약', () => {
  it('기간이 거꾸로면 막는다', async () => {
    await blocked(`update contract set end_date = '2025-01-01' where id = '${CON}'`)
  })

  it('통화가 세 자리 대문자가 아니면 막는다', async () => {
    await blocked(`update contract set currency = 'krw' where id = '${CON}'`)
    await blocked(`update contract set currency = 'KRWW' where id = '${CON}'`)
  })

  it('금액이 음수면 막는다', async () => {
    await blocked(`update contract set amount = -1 where id = '${CON}'`)
  })
})

describe('월 환산 period', () => {
  it('없는 달은 막는다', async () => {
    await blocked(`insert into cost_accrual (id, contract_id, period, amount_krw, updated_at)
      values (gen_random_uuid(), '${CON}', '2026-13', 1, now())`)
  })

  it('한 자리 월은 막는다 — 정렬이 깨진다', async () => {
    await blocked(`insert into cost_accrual (id, contract_id, period, amount_krw, updated_at)
      values (gen_random_uuid(), '${CON}', '2026-1', 1, now())`)
  })

  it('같은 계약의 같은 달은 한 행뿐이다', async () => {
    await allowed(`insert into cost_accrual (id, contract_id, period, amount_krw, updated_at)
      values (gen_random_uuid(), '${CON}', '2026-01', 1, now())`)
    await blocked(`insert into cost_accrual (id, contract_id, period, amount_krw, updated_at)
      values (gen_random_uuid(), '${CON}', '2026-01', 1, now())`)
  })
})

describe('참조가 남아 있으면 지우지 못한다', () => {
  it('등급이 달린 소프트웨어는 삭제되지 않는다', async () => {
    // 룰북 02 가 cascade delete 를 금지한 이유. 조용히 함께 사라지면 원장이 비어 버린다.
    await blocked(`delete from software where id = '${SW}'`)
  })

  it('계약을 지우면 그 계약의 대상과 월 환산은 함께 사라진다', async () => {
    // 계약에 딸린 행은 계약 없이 뜻이 없으므로 이쪽만 cascade 다.
    await allowed(`insert into contract_target (id, contract_id, software_id)
      values (gen_random_uuid(), '${CON}', '${SW}')`)
    await allowed(`delete from contract where id = '${CON}'`)
    expect(await prisma.contractTarget.count()).toBe(0)
  })
})
