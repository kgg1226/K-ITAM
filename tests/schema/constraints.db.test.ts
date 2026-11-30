// 스키마 제약 테스트. Prisma 문법으로 선언할 수 없어 마이그레이션 SQL 에 직접 건 것들이다.
// 문법으로 선언한 제약은 Prisma 가 지켜 주지만 이것들은 아무도 지켜 주지 않는다 —
// 마이그레이션을 손으로 고치다 빠뜨리면 조용히 사라지므로 여기서 매번 확인한다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'

const SW = '11111111-1111-1111-1111-111111111111'
const PLAN = '22222222-2222-2222-2222-222222222222'
const CON = '33333333-3333-3333-3333-333333333333'
const PERSON = '44444444-4444-4444-4444-444444444444'

/** 제약 검증용 밑자료. id 를 고정해 두면 SQL 을 짧게 쓸 수 있다. */
async function fixture() {
  await prisma.$executeRawUnsafe(`
    insert into person (id, email, name, updated_at)
      values ('${PERSON}', 'constraint@example.com', '제약검증', now());
    insert into software (id, name, type, updated_at)
      values ('${SW}', '제약검증', 'SAAS', now());
    insert into license_plan (id, software_id, name, updated_at)
      values ('${PLAN}', '${SW}', '풀', now());
    insert into contract (id, name, cycle, amount, currency, start_date, end_date, months, updated_at)
      values ('${CON}', '제약검증', 'ANNUAL', 1000, 'KRW', '2026-01-01', '2026-12-31', 12, now());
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

describe('계약 대상의 플랜 — 같은 소프트웨어의 플랜만 (02-data-model contract_target, 2026-11-18)', () => {
  const OTHER_SW = '77777777-7777-7777-7777-777777777777'
  const OTHER_PLAN = '88888888-8888-8888-8888-888888888888'

  it('그 소프트웨어의 플랜이면 받는다', async () => {
    await allowed(`insert into contract_target (id, contract_id, software_id, plan_id)
      values (gen_random_uuid(), '${CON}', '${SW}', '${PLAN}')`)
  })

  it('다른 소프트웨어의 플랜은 막는다 — 복합 외래키', async () => {
    await prisma.$executeRawUnsafe(`
      insert into software (id, name, type, updated_at) values ('${OTHER_SW}', '다른 제품', 'SAAS', now());
      insert into license_plan (id, software_id, name, updated_at) values ('${OTHER_PLAN}', '${OTHER_SW}', '기본', now());
    `)
    await blocked(`insert into contract_target (id, contract_id, software_id, plan_id)
      values (gen_random_uuid(), '${CON}', '${SW}', '${OTHER_PLAN}')`,
      'contract_target_plan_id_software_id_fkey')
  })

  it('자산 대상에 플랜을 적으면 막는다 — 복합 외래키는 소프트웨어 칸이 비면 보지 않으므로 CHECK 가 막는다', async () => {
    // 자산 id 는 없는 값이다. CHECK 는 외래키(트리거)보다 먼저 걸리므로 어느 제약이 막았는지 가를 수 있다.
    await blocked(`insert into contract_target (id, contract_id, asset_id, plan_id)
      values (gen_random_uuid(), '${CON}', gen_random_uuid(), '${PLAN}')`,
      'contract_target_plan_needs_software')
  })

  it('그 플랜을 가리키는 계약이 있으면 플랜을 지우지 못한다 — Restrict', async () => {
    await allowed(`insert into contract_target (id, contract_id, software_id, plan_id)
      values (gen_random_uuid(), '${CON}', '${SW}', '${PLAN}')`)
    await blocked(`delete from license_plan where id = '${PLAN}'`, 'contract_target_plan_id_software_id_fkey')
  })
})

describe('계정 — 공용과 개인', () => {
  it('공용계정에 사용자를 넣으면 막는다', async () => {
    // 사용자 자리에 실제 사람 id 를 넣는다. 엉뚱한 uuid 를 넣으면 외래키가 먼저 거부해
    // CHECK 가 사라져도 통과한다.
    await blocked(`insert into software_account
      (id, software_id, is_shared, person_id, shared_account_responsible_id, consumes_seat, updated_at)
      values (gen_random_uuid(), '${SW}', true, '${PERSON}', '${PERSON}', false, now())`,
      'software_account_shared_person')
  })

  it('개인 계정에 사용자가 없으면 막는다', async () => {
    await blocked(`insert into software_account (id, software_id, is_shared, consumes_seat, updated_at)
      values (gen_random_uuid(), '${SW}', false, false, now())`, 'software_account_shared_person')
  })

  it('공용계정은 사용자 없이 받는다 — 책임자는 있어야 한다', async () => {
    await allowed(`insert into software_account
      (id, software_id, is_shared, shared_account_responsible_id, plan_id, updated_at)
      values (gen_random_uuid(), '${SW}', true, '${PERSON}', '${PLAN}', now())`)
  })
})

describe('좌석 상한 — null 과 0 은 다르다', () => {
  it('음수는 막는다', async () => {
    await blocked(`update license_plan set seat_total = -1 where id = '${PLAN}'`,
      'license_plan_seat_total_nonneg')
  })

  it('null 은 받는다 — 좌석 개념이 없는 내부 시스템', async () => {
    await allowed(`update license_plan set seat_total = null where id = '${PLAN}'`)
  })

  it('0 도 받는다 — 좌석을 다 뺀 상태', async () => {
    await allowed(`update license_plan set seat_total = 0 where id = '${PLAN}'`)
  })
})

describe('플랜 단가 기준 — 고를 수 있는 개월 수만, 단가와 짝(03-decisions 13-66, 리뷰 R-37)', () => {
  it('단가 없이 기준만 적으면 막는다', async () => {
    await blocked(`update license_plan set unit_price_months = 12 where id = '${PLAN}'`, 'license_plan_unit_price_months_paired')
  })

  it('단가만 적고 기준을 비우면 막는다', async () => {
    await blocked(`update license_plan set unit_price = 1000 where id = '${PLAN}'`, 'license_plan_unit_price_months_paired')
  })

  it('목록에 없는 개월 수(2 · 18 · 132)는 막는다', async () => {
    for (const m of [2, 18, 132]) {
      await blocked(`update license_plan set unit_price = 1000, unit_price_months = ${m} where id = '${PLAN}'`, 'license_plan_unit_price_months_valid')
    }
  })

  it('월 · 분기 · 연 · 10년은 받고, 둘 다 비우는 것도 받는다', async () => {
    for (const m of [1, 3, 12, 120]) {
      await allowed(`update license_plan set unit_price = 1000, unit_price_months = ${m} where id = '${PLAN}'`)
    }
    await allowed(`update license_plan set unit_price = null, unit_price_months = null where id = '${PLAN}'`)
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

  it('외화인데 환율을 비우면 막는다', async () => {
    // 이 길로 들어온 계약은 월 환산이 외화 숫자를 그대로 원화로 적었다 (4-C 리뷰 치명 1)
    await blocked(
      `update contract set currency = 'USD' where id = '${CON}'`,
      'contract_fx_pairs_currency',
    )
  })

  it('원화인데 환율을 적으면 막는다', async () => {
    await blocked(
      `update contract set fx_rate = 1400 where id = '${CON}'`,
      'contract_fx_pairs_currency',
    )
  })

  it('외화에 환율을 함께 적으면 받는다', async () => {
    await allowed(
      `update contract set currency = 'USD', fx_rate = 1400 where id = '${CON}'`,
    )
    await allowed(`update contract set currency = 'KRW', fx_rate = null where id = '${CON}'`)
  })

  it('원화에 환율 자동 적용을 켜면 막는다', async () => {
    await blocked(
      `update contract set fx_auto = true where id = '${CON}'`,
      'contract_krw_no_fx_auto',
    )
  })

  it('금액이 음수면 막는다', async () => {
    await blocked(`update contract set amount = -1 where id = '${CON}'`, 'contract_amount_nonneg')
  })

  it('계약 개월 수는 1 이상이다 — 상한(날짜가 걸친 달 수)은 service 가 본다 (03-decisions 13-1, R-34)', async () => {
    await blocked(`update contract set months = 0 where id = '${CON}'`, 'contract_months_positive')
    await allowed(`update contract set months = 1 where id = '${CON}'`)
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
  it('플랜이 달린 소프트웨어는 삭제되지 않는다', async () => {
    // 룰북 02 가 cascade delete 를 금지한 이유. 조용히 함께 사라지면 원장이 비어 버린다.
    await blocked(`delete from software where id = '${SW}'`, 'license_plan_software_id_fkey')
  })

  // 계약 삭제의 cascade 는 결함으로 판정됐다(리뷰 치명 2). 회계와 맞춘 월 환산이
  // 흔적 없이 사라진다. 어떻게 둘지 정해지면 그 동작을 여기에 적는다.
})

describe('계정 — 플랜과 좌석', () => {
  const OTHER_SW = '55555555-5555-5555-5555-555555555555'
  const OTHER_PLAN = '66666666-6666-6666-6666-666666666666'

  async function otherSoftware() {
    await prisma.$executeRawUnsafe(`
      insert into software (id, name, type, updated_at)
        values ('${OTHER_SW}', '다른제품', 'SAAS', now());
      insert into license_plan (id, software_id, name, updated_at)
        values ('${OTHER_PLAN}', '${OTHER_SW}', '기본', now());
    `)
  }

  it('다른 소프트웨어의 플랜을 가리키지 못한다', async () => {
    await otherSoftware()
    // 단일 외래키로는 통과한다. 좌석 집계가 엉뚱한 소프트웨어에 붙는다.
    await blocked(`insert into software_account
      (id, software_id, plan_id, is_shared, person_id, updated_at)
      values (gen_random_uuid(), '${SW}', '${OTHER_PLAN}', false, '${PERSON}', now())`,
      'software_account_plan_id_software_id_fkey')
  })

  it('좌석을 쓴다고 적으려면 플랜이 있어야 한다', async () => {
    // 플랜 없이 좌석을 쓰면 묶을 플랜이 없어 어느 좌석 바에도 나타나지 않는다.
    await blocked(`insert into software_account
      (id, software_id, is_shared, person_id, consumes_seat, updated_at)
      values (gen_random_uuid(), '${SW}', false, '${PERSON}', true, now())`,
      'software_account_seat_needs_plan')
  })

  it('플랜이 없어도 좌석을 쓰지 않으면 받는다 — 관리 전용·내부시스템 계정', async () => {
    await allowed(`insert into software_account
      (id, software_id, is_shared, person_id, consumes_seat, is_admin, updated_at)
      values (gen_random_uuid(), '${SW}', false, '${PERSON}', false, true, now())`)
  })

  it('공용계정에는 책임자가 있어야 한다', async () => {
    await blocked(`insert into software_account
      (id, software_id, is_shared, consumes_seat, updated_at)
      values (gen_random_uuid(), '${SW}', true, false, now())`,
      'software_account_shared_responsible')
  })

  it('개인 계정에는 책임자 칸을 쓰지 않는다', async () => {
    await blocked(`insert into software_account
      (id, software_id, is_shared, person_id, shared_account_responsible_id, consumes_seat, updated_at)
      values (gen_random_uuid(), '${SW}', false, '${PERSON}', '${PERSON}', false, now())`,
      'software_account_shared_responsible')
  })

  it('같은 사람이 같은 플랜을 두 번 갖지 못한다', async () => {
    await allowed(`insert into software_account
      (id, software_id, plan_id, is_shared, person_id, updated_at)
      values (gen_random_uuid(), '${SW}', '${PLAN}', false, '${PERSON}', now())`)
    await blocked(`insert into software_account
      (id, software_id, plan_id, is_shared, person_id, updated_at)
      values (gen_random_uuid(), '${SW}', '${PLAN}', false, '${PERSON}', now())`,
      'software_account_one_per_plan')
  })

  it('다른 플랜이면 둘 다 받는다 — 풀 + 뷰어', async () => {
    await prisma.$executeRawUnsafe(`insert into license_plan (id, software_id, name, updated_at)
      values ('77777777-7777-7777-7777-777777777777', '${SW}', '뷰어', now())`)
    await allowed(`insert into software_account
      (id, software_id, plan_id, is_shared, person_id, updated_at)
      values (gen_random_uuid(), '${SW}', '${PLAN}', false, '${PERSON}', now())`)
    await allowed(`insert into software_account
      (id, software_id, plan_id, is_shared, person_id, updated_at)
      values (gen_random_uuid(), '${SW}', '77777777-7777-7777-7777-777777777777', false, '${PERSON}', now())`)
  })
})

describe('결제와 월 환산', () => {
  const PAY = '88888888-8888-8888-8888-888888888888'
  const CON2 = '99999999-9999-9999-9999-999999999999'

  it('외화를 적었으면 통화와 환율도 적는다', async () => {
    await blocked(`insert into payment (id, contract_id, paid_at, amount_foreign, amount_krw, updated_at)
      values (gen_random_uuid(), '${CON}', '2026-03-15', 2700, 3960000, now())`,
      'payment_foreign_needs_rate')
    await allowed(`insert into payment
      (id, contract_id, paid_at, amount_foreign, currency, fx_rate, amount_krw, updated_at)
      values (gen_random_uuid(), '${CON}', '2026-03-15', 2700, 'USD', 1466.666667, 3960000, now())`)
  })

  it('환불은 음수 결제 행으로 남긴다', async () => {
    // 전표와 줄이 1:1 로 맞게 둔다. 그래서 음수 CHECK 를 걸지 않는다.
    await allowed(`insert into payment (id, contract_id, paid_at, amount_krw, note, updated_at)
      values (gen_random_uuid(), '${CON}', '2026-05-20', -500000, '중도 해지 환불', now())`)
  })

  it('원화에 소수점을 적으면 반올림되지 않고 자리가 없다', async () => {
    await allowed(`insert into payment (id, contract_id, paid_at, amount_krw, updated_at)
      values ('${PAY}', '${CON}', '2026-03-15', 3960000, now())`)
    const row = await prisma.payment.findUniqueOrThrow({ where: { id: PAY } })
    expect(row.amountKrw.toString()).toBe('3960000')
  })

  it('월 환산이 다른 계약의 결제를 가리키지 못한다', async () => {
    await prisma.$executeRawUnsafe(`
      insert into payment (id, contract_id, paid_at, amount_krw, updated_at)
        values ('${PAY}', '${CON}', '2026-03-15', 3960000, now());
      insert into contract (id, name, cycle, amount, currency, start_date, end_date, months, updated_at)
        values ('${CON2}', '다른계약', 'MONTHLY', 100, 'KRW', '2026-01-01', '2026-12-31', 12, now());
    `)
    await blocked(`insert into cost_accrual
      (id, contract_id, payment_id, period, amount_krw, updated_at)
      values (gen_random_uuid(), '${CON2}', '${PAY}', '2026-03', 330000, now())`,
      'cost_accrual_payment_id_contract_id_fkey')
  })

  it('월 환산이 물고 있는 결제는 지워지지 않는다', async () => {
    await prisma.$executeRawUnsafe(`
      insert into payment (id, contract_id, paid_at, amount_krw, updated_at)
        values ('${PAY}', '${CON}', '2026-03-15', 3960000, now());
      insert into cost_accrual (id, contract_id, payment_id, period, amount_krw, updated_at)
        values (gen_random_uuid(), '${CON}', '${PAY}', '2026-03', 330000, now());
    `)
    // 결제를 먼저 지워 "이 행은 남긴다" 는 표시를 풀고, 그 뒤 계약을 지우는 경로를 막는다.
    await blocked(`delete from payment where id = '${PAY}'`,
      'cost_accrual_payment_id_contract_id_fkey')
  })

  it('결제가 있으면 계약을 지우지 못한다', async () => {
    await prisma.$executeRawUnsafe(`insert into payment (id, contract_id, paid_at, amount_krw, updated_at)
      values ('${PAY}', '${CON}', '2026-03-15', 3960000, now())`)
    await blocked(`delete from contract where id = '${CON}'`, 'payment_contract_id_fkey')
  })

  it('결제가 없으면 계약을 지울 수 있고 월 환산도 함께 사라진다', async () => {
    // 결제가 안 붙은 월 환산은 함께 지워도 잃을 숫자가 없다.
    await allowed(`insert into cost_accrual (id, contract_id, period, amount_krw, updated_at)
      values (gen_random_uuid(), '${CON}', '2026-01', 330000, now())`)
    await allowed(`delete from contract where id = '${CON}'`)
    expect(await prisma.costAccrual.count()).toBe(0)
  })

  it('중도 해지일을 적을 수 있다', async () => {
    await allowed(`update contract set terminated_at = '2026-06-30' where id = '${CON}'`)
    const row = await prisma.contract.findUniqueOrThrow({ where: { id: CON } })
    expect(row.terminatedAt?.toISOString().slice(0, 10)).toBe('2026-06-30')
  })

  it('보관은 해지와 별개로 적힌다', async () => {
    // 보관은 목록에서 치우기만 한다. 해지와 섞으면 비용 숫자가 틀어진다.
    await allowed(`update contract set archived_at = now() where id = '${CON}'`)
    const row = await prisma.contract.findUniqueOrThrow({ where: { id: CON } })
    expect(row.archivedAt).not.toBeNull()
    expect(row.terminatedAt).toBeNull()
  })
})

describe('첨부', () => {
  it('없는 계약을 가리키는 첨부는 들어가지 않는다', async () => {
    await blocked(`insert into attachment (id, contract_id, file_key, filename, size, uploaded_by)
      values (gen_random_uuid(), '99999999-9999-9999-9999-999999999999', 'k', '계약서.pdf', 1, 'u')`,
      'attachment_contract_id_fkey')
  })

  it('첨부가 달린 계약은 지워지지 않는다', async () => {
    await allowed(`insert into attachment (id, contract_id, file_key, filename, size, uploaded_by)
      values (gen_random_uuid(), '${CON}', 'k', '계약서.pdf', 1, 'u')`)
    await blocked(`delete from contract where id = '${CON}'`, 'attachment_contract_id_fkey')
  })
})

describe('자동 차단 — 살아 있는 차단은 IP 당 하나 (03-flows 3)', () => {
  it('풀리지 않은 차단이 있는 IP 에 하나 더 걸지 못한다', async () => {
    await allowed(`insert into block (id, ip, reason) values (gen_random_uuid(), '203.0.113.7', 'r')`)
    await blocked(`insert into block (id, ip, reason) values (gen_random_uuid(), '203.0.113.7', 'r')`, 'block_ip_active_key')
  })

  it('해제된 차단은 몇 개든 남는다 — 이력이다', async () => {
    await allowed(`insert into block (id, ip, reason, released_at) values (gen_random_uuid(), '203.0.113.7', 'r', now())`)
    await allowed(`insert into block (id, ip, reason, released_at) values (gen_random_uuid(), '203.0.113.7', 'r', now())`)
    await allowed(`insert into block (id, ip, reason) values (gen_random_uuid(), '203.0.113.7', 'r')`)
  })
})
