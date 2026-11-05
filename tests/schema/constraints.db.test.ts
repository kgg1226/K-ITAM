// 스키마 제약 테스트. Prisma 문법으로 선언할 수 없어 마이그레이션 SQL 에 직접 건 것들이다.
// 문법으로 선언한 제약은 Prisma 가 지켜 주지만 이것들은 아무도 지켜 주지 않는다 —
// 마이그레이션을 손으로 고치다 빠뜨리면 조용히 사라지므로 여기서 매번 확인한다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'

const SW = '11111111-1111-1111-1111-111111111111'
const TIER = '22222222-2222-2222-2222-222222222222'
const CON = '33333333-3333-3333-3333-333333333333'
const PERSON = '44444444-4444-4444-4444-444444444444'

/** 제약 검증용 밑자료. id 를 고정해 두면 SQL 을 짧게 쓸 수 있다. */
async function fixture() {
  await prisma.$executeRawUnsafe(`
    insert into person (id, email, name, updated_at)
      values ('${PERSON}', 'constraint@example.com', '제약검증', now());
    insert into software (id, name, type, updated_at)
      values ('${SW}', '제약검증', 'saas', now());
    insert into license_tier (id, software_id, name, updated_at)
      values ('${TIER}', '${SW}', '풀', now());
    insert into contract (id, name, cycle, amount, currency, start_date, end_date, updated_at)
      values ('${CON}', '제약검증', 'annual', 1000, 'KRW', '2026-01-01', '2026-12-31', now());
  `)
}

/**
 * DB 가 막아야 하는 SQL. **어느 제약에 걸렸는지까지 본다.**
 *
 * 그냥 `rejects.toThrow()` 로 두면 문법 오류·없는 칸·엉뚱한 외래키로 거부돼도 통과한다.
 * 그러면 정작 검사하려던 제약을 지워도 테스트는 초록인 채 아무것도 증명하지 않는다.
 */
async function blocked(sql: string, constraint: string) {
  await expect(prisma.$executeRawUnsafe(sql)).rejects.toThrow(new RegExp(constraint))
}

/**
 * DB 가 받아야 하는 SQL. 영향받은 행이 정확히 하나여야 한다.
 * `toBeDefined()` 로 두면 0건 갱신(대상 행이 없는 update)도 통과한다.
 */
async function allowed(sql: string) {
  await expect(prisma.$executeRawUnsafe(sql)).resolves.toBe(1)
}

beforeEach(async () => { await cleanDb(); await fixture() })
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

describe('계약 대상 — 자산이거나 소프트웨어, 하나만', () => {
  it('둘 다 채우면 막는다', async () => {
    await blocked(`insert into contract_target (id, contract_id, asset_id, software_id)
      values (gen_random_uuid(), '${CON}', '${SW}', '${SW}')`, 'contract_target_one_kind')
  })

  it('둘 다 비우면 막는다', async () => {
    await blocked(`insert into contract_target (id, contract_id)
      values (gen_random_uuid(), '${CON}')`, 'contract_target_one_kind')
  })

  it('하나만 채우면 받는다', async () => {
    await allowed(`insert into contract_target (id, contract_id, software_id)
      values (gen_random_uuid(), '${CON}', '${SW}')`)
  })

  it('같은 계약에 같은 대상을 두 번 걸지 못한다', async () => {
    await allowed(`insert into contract_target (id, contract_id, software_id)
      values (gen_random_uuid(), '${CON}', '${SW}')`)
    await blocked(`insert into contract_target (id, contract_id, software_id)
      values (gen_random_uuid(), '${CON}', '${SW}')`, 'contract_target_contract_id_software_id_key')
  })
})

describe('계정 — 공용과 개인', () => {
  it('공용계정에 보유자를 넣으면 막는다', async () => {
    // 보유자 자리에 실제 사람 id 를 넣는다. 엉뚱한 uuid 를 넣으면 외래키가 먼저 거부해
    // CHECK 가 사라져도 통과한다.
    await blocked(`insert into software_account (id, software_id, is_shared, person_id, updated_at)
      values (gen_random_uuid(), '${SW}', true, '${PERSON}', now())`, 'software_account_shared_person')
  })

  it('개인 계정에 보유자가 없으면 막는다', async () => {
    await blocked(`insert into software_account (id, software_id, is_shared, updated_at)
      values (gen_random_uuid(), '${SW}', false, now())`, 'software_account_shared_person')
  })

  it('공용계정은 보유자 없이 받는다', async () => {
    await allowed(`insert into software_account (id, software_id, is_shared, updated_at)
      values (gen_random_uuid(), '${SW}', true, now())`)
  })
})

describe('좌석 수 — null 과 0 은 다르다', () => {
  it('음수는 막는다', async () => {
    await blocked(`update license_tier set seat_total = -1 where id = '${TIER}'`,
      'license_tier_seat_total_nonneg')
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
    await blocked(`update contract set end_date = '2025-01-01' where id = '${CON}'`,
      'contract_period_order')
  })

  it('통화가 세 자리 대문자가 아니면 막는다', async () => {
    await blocked(`update contract set currency = 'krw' where id = '${CON}'`, 'contract_currency_iso')
    await blocked(`update contract set currency = 'KRWW' where id = '${CON}'`, 'contract_currency_iso')
  })

  it('금액이 음수면 막는다', async () => {
    await blocked(`update contract set amount = -1 where id = '${CON}'`, 'contract_amount_nonneg')
  })
})

describe('월 환산 period', () => {
  it('없는 달은 막는다', async () => {
    await blocked(`insert into cost_accrual (id, contract_id, period, amount_krw, updated_at)
      values (gen_random_uuid(), '${CON}', '2026-13', 1, now())`, 'cost_accrual_period_format')
  })

  it('한 자리 월은 막는다 — 정렬이 깨진다', async () => {
    await blocked(`insert into cost_accrual (id, contract_id, period, amount_krw, updated_at)
      values (gen_random_uuid(), '${CON}', '2026-1', 1, now())`, 'cost_accrual_period_format')
  })

  it('같은 계약의 같은 달은 한 행뿐이다', async () => {
    await allowed(`insert into cost_accrual (id, contract_id, period, amount_krw, updated_at)
      values (gen_random_uuid(), '${CON}', '2026-01', 1, now())`)
    await blocked(`insert into cost_accrual (id, contract_id, period, amount_krw, updated_at)
      values (gen_random_uuid(), '${CON}', '2026-01', 1, now())`, 'cost_accrual_contract_id_period_key')
  })
})

describe('참조가 남아 있으면 지우지 못한다', () => {
  it('등급이 달린 소프트웨어는 삭제되지 않는다', async () => {
    // 룰북 02 가 cascade delete 를 금지한 이유. 조용히 함께 사라지면 원장이 비어 버린다.
    await blocked(`delete from software where id = '${SW}'`, 'license_tier_software_id_fkey')
  })

  // 계약 삭제의 cascade 는 결함으로 판정됐다(리뷰 치명 2). 회계와 맞춘 월 환산이
  // 흔적 없이 사라진다. 어떻게 둘지 정해지면 그 동작을 여기에 적는다.
})
