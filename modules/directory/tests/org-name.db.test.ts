// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 같은 상위 아래 같은 이름의 조직(02-data-model org · 03-decisions 13-178, 리뷰 R-93).
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import { Conflict } from '@/core/domain/errors'
import { toResponse } from '@/core/http/respond'
import { createOrg, updateOrg } from '../service'
import { ko } from '../locales/ko'
import { OLD_ADMIN, asCtx } from '@/tests/ctx'

const admin = asCtx('u-admin', OLD_ADMIN)

beforeEach(clean)
afterAll(async () => {
  await clean()
  await prisma.$disconnect()
})

const row = (id: string) => prisma.org.findUniqueOrThrow({ where: { id } })
const taken = (name: string) => new Conflict(ko.orgNameTaken(name))

describe('만들기', () => {
  it('최상위끼리 같은 이름은 막히고 409 와 정해진 문구다 — 앞뒤 공백을 빼고 본다', async () => {
    await createOrg(admin, { parentId: null, name: '개발팀' })
    const err = await createOrg(admin, { parentId: null, name: ' 개발팀 ' }).catch((e: unknown) => e)
    expect(err).toEqual(taken('개발팀'))
    const res = toResponse(err)
    expect(res.status).toBe(409)
    expect((await res.json()).message).toBe('같은 상위 조직 아래 "개발팀" 조직이 이미 있습니다.')
    expect(await prisma.org.count({ where: { name: '개발팀' } })).toBe(1)
    // 막힌 만들기는 이력도 남기지 않는다
    expect(await prisma.changeLog.count({ where: { entity: 'org', type: 'ORG_CREATE' } })).toBe(1)
  })

  it('같은 상위 아래 같은 이름은 막히고, 상위가 다르면 허용한다', async () => {
    const hq = await createOrg(admin, { parentId: null, name: '본사' })
    const lab = await createOrg(admin, { parentId: null, name: '연구소' })
    await createOrg(admin, { parentId: hq.id, name: '운영팀' })
    await expect(createOrg(admin, { parentId: hq.id, name: '운영팀' })).rejects.toEqual(taken('운영팀'))
    await expect(createOrg(admin, { parentId: lab.id, name: '운영팀' })).resolves.toHaveProperty('id')
  })

  it('같은 때 두 번 만들어도 하나만 들어간다', async () => {
    const out = await Promise.allSettled([
      createOrg(admin, { parentId: null, name: '보안팀' }), createOrg(admin, { parentId: null, name: '보안팀' }),
    ])
    expect(out.filter((o) => o.status === 'fulfilled')).toHaveLength(1)
    expect(await prisma.org.count({ where: { name: '보안팀' } })).toBe(1)
  })
})

describe('이름 바꾸기 · 상위 옮기기', () => {
  it('이름을 바꿔 같은 상위의 다른 조직과 겹치게 하면 막힌다', async () => {
    const hq = await createOrg(admin, { parentId: null, name: '본사' })
    await createOrg(admin, { parentId: hq.id, name: '개발팀' })
    const ops = await createOrg(admin, { parentId: hq.id, name: '운영팀' })
    await expect(updateOrg(admin, { id: ops.id, version: 0, name: '개발팀' })).rejects.toEqual(taken('개발팀'))
    expect((await row(ops.id)).name).toBe('운영팀')
  })

  it('상위를 옮겨 그 상위 아래 같은 이름과 겹치게 하면 막힌다 — 최상위로 올리는 것도', async () => {
    const hq = await createOrg(admin, { parentId: null, name: '본사' })
    const lab = await createOrg(admin, { parentId: null, name: '연구소' })
    await createOrg(admin, { parentId: hq.id, name: '운영팀' })
    const ops2 = await createOrg(admin, { parentId: lab.id, name: '운영팀' })
    await expect(updateOrg(admin, { id: ops2.id, version: 0, parentId: hq.id })).rejects.toEqual(taken('운영팀'))
    await createOrg(admin, { parentId: null, name: '운영팀' })
    await expect(updateOrg(admin, { id: ops2.id, version: 0, parentId: null })).rejects.toEqual(taken('운영팀'))
    expect((await row(ops2.id)).parentId).toBe(lab.id)
  })

  it('자기 자신은 겹침이 아니다 — 같은 이름 그대로 저장 · 앞뒤 공백만 바꾼 저장은 된다', async () => {
    const dev = await createOrg(admin, { parentId: null, name: '개발팀' })
    await updateOrg(admin, { id: dev.id, version: 0, name: '개발팀' })
    await updateOrg(admin, { id: dev.id, version: 1, name: ' 개발팀 ' })
    expect((await row(dev.id)).name).toBe('개발팀')
  })

  it('이미 겹쳐 있던 조직은 그대로 두고, 이름 · 상위를 바꾸지 않는 저장(순서 · 조직장)은 막지 않는다', async () => {
    // 규칙 이전에 생긴 겹침 — 마이그레이션 · 유일 인덱스를 두지 않으므로 표에 바로 넣어 만든다(테스트 준비)
    const a = await prisma.org.create({ data: { parentId: null, name: '인사팀', sortOrder: 0 } })
    const b = await prisma.org.create({ data: { parentId: null, name: '인사팀', sortOrder: 1 } })
    await updateOrg(admin, { id: a.id, version: 0, sortOrder: 5 })
    await updateOrg(admin, { id: b.id, version: 0, name: '인사팀', headId: null })
    // 다른 이름으로 바꾸면 겹침이 풀린다
    await updateOrg(admin, { id: b.id, version: 1, name: '인사지원팀' })
    expect((await row(b.id)).name).toBe('인사지원팀')
  })
})
