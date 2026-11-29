// 변경 이력의 변경 내용 한 줄 · 항목별 전 · 후 표(03-decisions 13-25) · 시드 줄의 수행자(13-26). DB 를 쓰는 테스트다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { countChangesByEntity, getChange, listChanges, listChangesForExport, writeSeedChangeLog } from '@/core/app/record/change-log'
import { changeEntityChoices } from '@/core/domain/change-words'
import { createClass, updateClass } from '@/modules/classification/service'
import { OLD_ADMIN, asCtx } from '@/tests/ctx'

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

describe('변경 이력 — 변경 내용 한 줄 · 항목별 표(03-decisions 13-25)', () => {
  it('고친 기록은 바뀐 칸만 한 줄과 표로 — 기술 칸(id · version · 시각)은 나오지 않는다', async () => {
    const c = await createClass(admin, { parentId: null, name: '노트북', code: 'NB' })
    await updateClass(admin, { id: c.id, version: 0, name: '랩톱' })
    const [upd, made] = await listChanges(admin, { entity: 'classification' })
    expect(upd!.summary).toEqual({ kind: 'pair', label: '이름', before: '노트북', after: '랩톱', more: 0 })
    expect(made!.summary).toMatchObject({ kind: 'text', text: expect.stringContaining('노트북') })

    const d = (await getChange(admin, upd!.id))!
    expect(d.items).toEqual([{ key: 'name', label: '이름', before: '노트북', after: '랩톱' }])
    expect(d.items.map((i) => i.key)).not.toContain('version')
    expect(d.items.map((i) => i.key)).not.toContain('updatedAt')
    // 펼친 행 dto 는 전 · 후 원값을 싣지 않는다 — 화면은 항목별 표만 그린다(절대 규칙 2)
    expect(Object.keys(d)).not.toContain('before')
    expect(Object.keys(d)).not.toContain('after')
  })
})

describe('시드가 남긴 줄 — 수행자 "시스템(초기 자료)"(03-decisions 13-26)', () => {
  it('source = seed 인 USER_CREATE 는 목록 · 상세 · 내보내기 모두 "시스템(초기 자료)", 이름 · 이메일은 적지 않는다', async () => {
    await prisma.$transaction((tx) => writeSeedChangeLog(tx, {
      entity: 'user', entityId: 'u-seed-check', type: 'USER_CREATE', label: '기본 계정 (최초 설치)',
      action: 'CREATE', after: { role: 'SUPERADMIN', mustChangePassword: true },
    }))
    const [row] = await listChanges(admin, { entity: 'user' })
    expect(row).toMatchObject({ type: 'USER_CREATE', actor: '시스템(초기 자료)', source: 'seed' })
    // 사용자 종류는 열거값의 축(user · role → Role)으로 화면의 말 — 내보내기 파일은 원값(03-decisions 13-27)
    expect(row!.summary).toEqual({ kind: 'text', text: '사용자 종류 최고 관리자 · 비밀번호 변경 필요 예' })
    expect((await getChange(admin, row!.id))!.actor).toBe('시스템(초기 자료)')
    const csv = JSON.stringify(await listChangesForExport(admin, { entity: 'user', from: '2000-01-01', to: '2099-12-31', limit: 10 }, { mask: false }))
    expect(csv).toContain('시스템(초기 자료)')
    expect(csv).toContain('SUPERADMIN')
    const stored = await prisma.changeLog.findUniqueOrThrow({ where: { id: row!.id } })
    expect(stored.actorId).toBeNull()
    expect(JSON.stringify(stored.after)).not.toMatch(/@|"email"|"name"|"password"/)
  })
})

describe('대상 종류 버튼 — 기록이 있는 종류만 · 많은 순 · 건수 합 = 전체(리뷰 59)', () => {
  it('건수는 목록과 같은 조건, 기록이 없는 종류는 버튼이 없고, 고른 0건 종류는 남는다', async () => {
    await createClass(admin, { parentId: null, name: '노트북', code: 'NB' })
    await createClass(admin, { parentId: null, name: '모니터', code: 'MN' })
    await prisma.$transaction((tx) => writeSeedChangeLog(tx, {
      entity: 'user', entityId: 'u-seed', type: 'USER_CREATE', label: '기본 계정 (최초 설치)', action: 'CREATE', after: { role: 'USER' },
    }))
    const counts = await countChangesByEntity(admin)
    const choices = changeEntityChoices(counts.byEntity, [])
    expect(choices.map((c) => [c.label, c.count])).toEqual([['분류', 2], ['로그인 계정', 1]])
    // 버튼 건수의 합이 "전체" — 모든 기록의 대상 종류가 표에 있다
    expect(choices.reduce((n, c) => n + c.count, 0)).toBe(counts.total)
    // 버튼 하나의 건수 = 그 종류만 고른 목록 수
    expect((await listChanges(admin, { entity: 'classification' })).length).toBe(2)
    // 기간 밖이면 버튼이 없고, 고른 종류는 0건이어도 남는다
    const none = await countChangesByEntity(admin, { from: '2000-01-01', to: '2000-01-02' })
    expect(changeEntityChoices(none.byEntity, [])).toEqual([])
    expect(changeEntityChoices(none.byEntity, ['attr_def'])).toEqual([{ value: 'attr_def', label: '속성 정의', count: 0 }])
  })
})

