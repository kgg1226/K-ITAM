// 삭제 · 변경의 확인 창(rulebook 04-ui "확인 창", docs/design/mockup/confirm-0101 "새로 표시하는 곳", 03-decisions 13-431 · 리뷰 R-389).
// 영향은 서버가 요청할 때 계산한다 — 확인 표시가 없으면 409 와 영향 줄을 돌려주고 아무것도 바꾸지 않는다. 영향이 0이면 확인 없이 처리한다.
// 속성 정의 · 분류 · 직무를 여기서 본다. 허용 IP · 상위 OS · 메신저 셋은 각 모듈의 DB 테스트(ip-guard · eol · slack-channel)에 있다.
// DB 를 쓰는 테스트다. 테스트는 층 검사의 예외라 여러 모듈의 api · service 를 직접 부른다.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import { NeedsConfirm } from '@/core/domain/errors'
import { createAttrDef, createClass, deleteAttrDef, deleteClass } from '@/modules/classification/service'
import { DELETE as attrDefDelete } from '@/modules/classification/api/attr-def-item'
import { registerAsset } from '@/modules/lifecycle/service'
import { createJobRole, deleteJobRole } from '@/modules/directory/service'
import { asSuper } from '@/tests/ctx'

vi.mock('@/core/auth/require-ctx', async () => {
  const t = await import('@/tests/ctx')
  return { requireCtx: async () => t.asSuper('u-confirm') }
})

const op = asSuper('u-confirm')
const ORIGIN = 'http://localhost:3000'
const blank = { serial: null, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null } as const

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

/** 확인을 요구했으면 영향 줄을, 아니면 실패 */
async function linesOf(p: Promise<unknown>): Promise<readonly string[]> {
  const e = await p.catch((x: unknown) => x)
  expect(e).toBeInstanceOf(NeedsConfirm)
  return (e as NeedsConfirm).lines
}
const deleteLogs = (entity: string) => prisma.changeLog.count({ where: { entity, action: 'DELETE' } })

async function classWith(keys: readonly string[], parentId: string | null = null, code = 'CF') {
  const c = await createClass(op, { parentId, name: `분류 ${code}`, code })
  const defs: Record<string, string> = {}
  for (const key of keys) {
    await createAttrDef(op, { classId: c.id, key, label: key, type: 'text', required: false, options: null })
    defs[key] = (await prisma.attrDef.findFirstOrThrow({ where: { classId: c.id, key } })).id
  }
  return { id: c.id, defs }
}

describe('속성 정의 삭제', () => {
  it('값을 입력한 자산이 있으면 확인 표시 없이는 409 와 영향 줄, 정의 · 값은 그대로 — 확인하면 삭제하고 이력', async () => {
    const c = await classWith(['memo'])
    for (const n of ['노트북 1', '노트북 2', '노트북 3']) await registerAsset(op, { ...blank, name: n, classId: c.id, attrs: { memo: '창가' } })
    await registerAsset(op, { ...blank, name: '빈 값', classId: c.id, attrs: {} })

    expect(await linesOf(deleteAttrDef(op, c.defs.memo!))).toEqual(['자산 3대에 입력한 값이 표시되지 않습니다.'])
    expect(await prisma.attrDef.count({ where: { id: c.defs.memo } })).toBe(1)
    expect(await deleteLogs('attr_def')).toBe(0)

    await deleteAttrDef(op, c.defs.memo!, { confirmed: true })
    expect(await prisma.attrDef.count({ where: { id: c.defs.memo } })).toBe(0)
    expect(await deleteLogs('attr_def')).toBe(1)
  })

  it('기능이 사용하는 키는 둘째 줄이 붙는다', async () => {
    const c = await classWith(['rack'])
    await registerAsset(op, { ...blank, name: '스위치', classId: c.id, attrs: { rack: 'A-1' } })
    expect(await linesOf(deleteAttrDef(op, c.defs.rack!))).toEqual([
      '자산 1대에 입력한 값이 표시되지 않습니다.',
      '이 속성을 사용하는 알림 · 점검에서도 제외됩니다.',
    ])
  })

  it('값을 입력한 자산이 없으면 확인 없이 삭제한다', async () => {
    const c = await classWith(['memo'])
    await registerAsset(op, { ...blank, name: '빈 값', classId: c.id, attrs: {} })
    await deleteAttrDef(op, c.defs.memo!)
    expect(await prisma.attrDef.count()).toBe(0)
  })

  it('상위 분류에 같은 키가 있으면 값이 계속 표시되므로 영향은 0', async () => {
    const top = await classWith(['memo'], null, 'TP')
    const sub = await classWith(['memo'], top.id, 'SB')
    await registerAsset(op, { ...blank, name: '노트북', classId: sub.id, attrs: { memo: '창가' } })
    await deleteAttrDef(op, sub.defs.memo!)
    expect(await prisma.attrDef.count({ where: { id: sub.defs.memo } })).toBe(0)
  })

  it('api 는 409 와 { confirm: { lines } } 를, ?confirm=1 이면 204 를 돌려준다', async () => {
    const c = await classWith(['memo'])
    await registerAsset(op, { ...blank, name: '노트북', classId: c.id, attrs: { memo: '창가' } })
    const call = (q: string) => attrDefDelete(
      new Request(`${ORIGIN}/api/classification/attr-defs/${c.defs.memo}${q}`, { method: 'DELETE', headers: { origin: ORIGIN } }),
      { params: Promise.resolve({ id: c.defs.memo! }) },
    )
    const first = await call('')
    expect(first.status).toBe(409)
    expect(await first.json()).toEqual({ message: '영향이 있어 확인이 필요합니다.', confirm: { lines: ['자산 1대에 입력한 값이 표시되지 않습니다.'] } })
    expect((await call('?confirm=1')).status).toBe(204)
    expect(await prisma.attrDef.count()).toBe(0)
  })
})

describe('분류 삭제', () => {
  it('속성 정의가 있으면 확인 표시 없이는 409, 확인하면 정의와 함께 삭제 — 정의가 없으면 확인 없이', async () => {
    const c = await classWith(['memo', 'size'])
    expect(await linesOf(deleteClass(op, c.id))).toEqual(['이 분류의 속성 정의 2개도 삭제됩니다.'])
    expect(await prisma.classification.count({ where: { id: c.id } })).toBe(1)
    await deleteClass(op, c.id, { confirmed: true })
    expect(await prisma.attrDef.count()).toBe(0)
    expect(await deleteLogs('classification')).toBe(1)

    const empty = await createClass(op, { parentId: null, name: '빈 분류', code: 'EM' })
    await deleteClass(op, empty.id)
    expect(await prisma.classification.count()).toBe(0)
  })
})

describe('직무 삭제', () => {
  it('기본 라이선스가 있으면 확인 표시 없이는 409, 확인하면 지정과 함께 삭제 — 없으면 확인 없이', async () => {
    await createJobRole(op, { name: '디자이너', cia: { c: 1, i: 1, a: 1 } })
    await createJobRole(op, { name: '개발자', cia: { c: 1, i: 1, a: 1 } })
    const [design, dev] = await Promise.all(['디자이너', '개발자'].map((name) => prisma.jobRole.findFirstOrThrow({ where: { name } })))
    const sw = await Promise.all(['문서 도구', '그림 도구', '회의 도구'].map((name) => prisma.software.create({ data: { name, type: 'SAAS' } })))
    await prisma.jobDefaultPlan.createMany({ data: sw.map((s) => ({ jobRoleId: design!.id, softwareId: s.id })) })

    expect(await linesOf(deleteJobRole(op, design!.id))).toEqual(['기본 라이선스 3개의 지정도 삭제됩니다.'])
    expect(await prisma.jobDefaultPlan.count()).toBe(3)
    await deleteJobRole(op, design!.id, { confirmed: true })
    expect(await prisma.jobRole.count({ where: { id: design!.id } })).toBe(0)
    expect(await prisma.jobDefaultPlan.count()).toBe(0)
    expect(await deleteLogs('job_role')).toBe(1)

    await deleteJobRole(op, dev!.id)
    expect(await prisma.jobRole.count()).toBe(0)
  })
})
