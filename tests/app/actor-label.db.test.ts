// 수행자 표시 — 이력의 수행자는 "이름 (이메일)" 로 보인다(screens.md "수행자 표시", 04-usage-feedback 1 · 9).
// 기록에는 ID 만 있고 dto 를 만드는 service 가 core/app/account/names.ts 로 붙인다. DB 를 쓰는 테스트다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { actorLabeler, actorNameLabeler } from '@/core/app/account/names'
import { countChangesByEntity, getChange, listChanges, listChangesForExport, type ChangeFilter } from '@/core/app/record/change-log'
import { createClass } from '@/modules/classification/service'
import { getAsset, registerAsset } from '@/modules/lifecycle/service'
import { OLD_ADMIN, asCtx, asUser } from '@/tests/ctx'
import { Forbidden } from '@/core/domain/errors'
import { showDate } from '@/core/ui/date'

/** 즉시 내보내기의 변경 이력 칸 · 줄을 한 글자로 — 들어 있는 값만 본다(파일 모양은 evidence 테스트가 본다) */
async function exportText(ctx: Parameters<typeof listChangesForExport>[0], f: ChangeFilter = {}, mask = false): Promise<string> {
  // 내보내기 창구는 기간의 두 끝을 요구한다(리뷰 63) — 이 테스트들은 넓은 기간으로 부른다
  const r = await listChangesForExport(ctx, { from: '2000-01-01', to: '2099-12-31', ...f, limit: 50_000 }, { mask })
  return [r.header, ...r.rows].map((row) => row.join(',')).join('\n')
}

// 계정 표(user)는 cleanDb 가 지우지 않는다(시드의 시스템 운영자). 이 파일이 만든 것만 지운다.
const IDS = ['u-actor-named', 'u-actor-noname']
async function users() {
  await prisma.user.deleteMany({ where: { id: { in: IDS } } })
  await prisma.user.create({ data: { id: IDS[0]!, email: 'hong@example.com', name: '홍길동', emailVerified: false } })
  await prisma.user.create({ data: { id: IDS[1]!, email: 'noname@example.com', name: '', emailVerified: false } })
}

beforeEach(async () => { await clean(); await users() })
afterAll(async () => {
  await clean()
  await prisma.user.deleteMany({ where: { id: { in: IDS } } })
  await prisma.$disconnect()
})

const named: Ctx = asCtx('u-actor-named', OLD_ADMIN)
const gone: Ctx = asCtx('0f1e2d3c-aaaa-bbbb-cccc-000000000000', OLD_ADMIN)
const blank = {
  serial: null, attrs: {}, model: null, osProduct: null,
  osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
}

describe('수행자를 고르는 함수 하나', () => {
  it('찾으면 "이름 (이메일)", 이름이 비면 이메일, 못 찾으면 "알 수 없음 (앞 8자)", 없으면 "시스템"', async () => {
    const label = await actorLabeler(['u-actor-named', 'u-actor-noname', gone.userId, null])
    expect(label('u-actor-named')).toBe('홍길동 (hong@example.com)')
    expect(label('u-actor-noname')).toBe('noname@example.com')
    expect(label(gone.userId)).toBe('알 수 없음 (0f1e2d3c)')
    expect(label(null)).toBe('시스템')
  })

  it('묶음 전체를 한 번에 받는다 — 빈 목록이면 DB 를 부르지 않아도 시스템은 시스템이다', async () => {
    const label = await actorLabeler([])
    expect(label(null)).toBe('시스템')
    expect(label('u-actor-named')).toBe('알 수 없음 (u-actor-)')
  })
})

describe('월간 내보내기 — 이름만, 대체 규칙은 화면과 같다(03-flows 15)', () => {
  it('이메일을 넣지 않는다 — 이름이 비면 이메일로 대신하지 않고 "알 수 없음"', async () => {
    const label = await actorNameLabeler(['u-actor-named', 'u-actor-noname', gone.userId, null])
    expect(label('u-actor-named')).toBe('홍길동')
    expect(label('u-actor-noname')).toBe('알 수 없음 (u-actor-)')
    expect(label(gone.userId)).toBe('알 수 없음 (0f1e2d3c)')
    expect(label(null)).toBe('시스템')
    for (const id of ['u-actor-named', 'u-actor-noname']) expect(label(id)).not.toContain('@')
  })
})

describe('변경 이력 — 화면의 목록·상세와 CSV 가 같은 말을 쓴다', () => {
  it('목록과 상세에 ID 가 아니라 수행자 표시가 간다', async () => {
    await createClass(named, { parentId: null, name: '노트북', code: 'NB' })
    await createClass(gone, { parentId: null, name: '모니터', code: 'MN' })
    const rows = await listChanges(named)
    expect(rows.map((r) => r.actor).sort()).toEqual(['알 수 없음 (0f1e2d3c)', '홍길동 (hong@example.com)'])
    // dto 에 ID 칸이 없다 — 화면으로 보내는 것은 dto 에 적은 칸뿐이다(절대 규칙 2)
    expect(Object.keys(rows[0]!)).not.toContain('actorId')
    const one = await getChange(named, rows[0]!.id)
    expect(one!.actor).toBe(rows[0]!.actor)
  })

  it('수행자가 없는 기록은 "시스템"', async () => {
    await prisma.changeLog.create({
      data: { entity: 'x', entityId: 'x', type: 'TEST', label: null, action: 'DELETE', actorId: null, source: 'system' },
    })
    expect((await listChanges(named))[0]!.actor).toBe('시스템')
  })

  it('내보내기의 수행자 칸도 같은 말이다 — 가림을 켜면 이름 · 이메일 둘 다 가린다', async () => {
    await createClass(named, { parentId: null, name: '노트북', code: 'NB' })
    const csv = await exportText(named)
    expect(csv).toContain('홍길동 (hong@example.com)')
    expect(csv).not.toContain('u-actor-named')
    const masked = await exportText(named, {}, true)
    expect(masked).toContain('홍*동 (hon***@example.com)')
    expect(masked).not.toMatch(/홍길동|hong@/)
  })
})

describe('자산 상세의 이력', () => {
  it('수행자 칸이 "이름 (이메일)" 이다', async () => {
    const { id } = await registerAsset(named, { name: '노바북', classId: null, ...blank })
    const a = await getAsset(named, id)
    expect(a.events.map((e) => e.actor)).toEqual(['홍길동 (hong@example.com)'])
    expect(Object.keys(a.events[0]!)).not.toContain('actorId')
  })
})

describe('변경 이력의 필터 버튼 건수(03-decisions S-1 · 13-5, step-U U-12a)', () => {
  it('대상 종류별로 세고 합이 전체와 같다 — 기간 조건은 목록과 같다, 변경 이력 조회 권한이 없으면 막는다', async () => {
    await createClass(named, { parentId: null, name: '노트북', code: 'NB' })
    await createClass(named, { parentId: null, name: '모니터', code: 'MON' })
    const all = await countChangesByEntity(named)
    expect(all.byEntity.classification).toBe(2)
    expect(all.total).toBe(Object.values(all.byEntity).reduce((s, n) => s + n, 0))
    expect(all.total).toBe((await listChanges(named)).length)
    // 기간 밖이면 0 — 목록과 같은 기간 조건을 쓴다
    expect((await countChangesByEntity(named, { to: '2000-01-01' })).total).toBe(0)
    await expect(countChangesByEntity(asUser('u-actor-noname'))).rejects.toBeInstanceOf(Forbidden)
  })
})

describe('변경 이력 대상 종류 여러 개 고르기 (03-decisions 13-7, R-36)', () => {
  it('대상 종류를 여럿 고르면 OR — 목록 · 내보내기가 같은 조건을 쓴다', async () => {
    await createClass(named, { parentId: null, name: '노트북', code: 'NB' })
    await prisma.changeLog.create({
      data: { entity: 'app_setting', entityId: 's-1', type: 'SETTING_CHANGE', label: '설정', action: 'UPDATE', actorId: named.userId, source: 'ui' },
    })
    const both = await listChanges(named, { entity: ['classification', 'app_setting'] })
    expect(both.map((r) => r.entity).sort()).toEqual(['app_setting', 'classification'])
    expect((await listChanges(named, { entity: ['app_setting'] })).map((r) => r.entity)).toEqual(['app_setting'])
    expect(await listChanges(named, { entity: [] })).toHaveLength(2)
    const csv = await exportText(named, { entity: ['app_setting'] })
    expect(csv).toContain('설정')
    expect(csv).not.toContain('노트북')
  })
})

describe('기간은 한국 날짜로 자른다 (리뷰 R-32)', () => {
  // 한국 2026-11-26 00:30 = UTC 2026-11-25 15:30 — UTC 로 자르면 전날 기록이 된다
  const KST_0030 = new Date('2026-11-25T15:30:00.000Z')
  // 한국 2026-11-27 08:30 = UTC 2026-11-26 23:30 — UTC 로 자르면 11-26 에 들어온다
  const NEXT_0830 = new Date('2026-11-26T23:30:00.000Z')

  async function row(id: string, at: Date) {
    await prisma.changeLog.create({
      data: { entity: 'setting', entityId: id, type: 'SETTING_CHANGE', label: id, action: 'UPDATE', actorId: named.userId, source: 'ui', at },
    })
  }

  it('한국 00:30 기록은 그날에 들고 전날에 들지 않는다 — 다음 날 08:30 은 그날에 들지 않는다. 목록 · 건수 · 내보내기가 같다', async () => {
    await row('r32-0030', KST_0030)
    await row('r32-next', NEXT_0830)
    const day26 = { from: '2026-11-26', to: '2026-11-26' }
    const rows = await listChanges(named, day26)
    expect(rows.map((r) => r.label)).toEqual(['r32-0030'])
    // 화면은 한국 시각으로 적는다 — UTC 로 자르면 "2026-11-25 15:30" 이었다
    expect(showDate(rows[0]!.at)).toBe('2026/11/26 00:30')
    expect((await listChanges(named, { from: '2026-11-25', to: '2026-11-25' })).map((r) => r.label)).toEqual([])
    expect((await listChanges(named, { from: '2026-11-27', to: '2026-11-27' })).map((r) => r.label)).toEqual(['r32-next'])
    expect((await countChangesByEntity(named, day26)).total).toBe(1)
    // 내보내기 파일의 시각 칸은 한국 시각(03-flows 15 "즉시 내보내기" — 다른 대상 파일과 같은 꼴) — 걸러지는 줄은 화면과 같다
    const csv = await exportText(named, day26)
    expect(csv).toContain('2026-11-26 00:30')
    expect(csv).not.toContain('r32-next')
  })
})
