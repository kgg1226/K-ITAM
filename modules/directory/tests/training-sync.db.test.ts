// DB 를 쓰는 테스트다. npm run test:db 로 돌린다. 보안 교육 · 서약 자동 수집(03-flows 34 · 03-decisions 13-290 · 리뷰 R-244)
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { generateKeyPairSync } from 'node:crypto'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { DEFAULT_ON, type FeatureId } from '@/core/domain/features'
import { fileStore } from '@/core/infra/file-store'
import {
  countStaleUnknownEmails, createPerson, changePersonStatus, getPersonDetail, getPledgeFile, getTrainingSyncLines,
  runTrainingSync, runTrainingSyncCleanup,
} from '../service'
import { SyncHttpError, type SyncFetch } from '../sync'
import { OLD_ADMIN, asCtx, asSuper } from '@/tests/ctx'

const on = (c: Ctx): Ctx => ({ ...c, features: new Set<FeatureId>([...(c.features ?? DEFAULT_ON), 'training-sync']) })
const su = on(asSuper('u-super'))
const admin = on(asCtx('u-admin', OLD_ADMIN))
const NOW = new Date('2026-12-19T20:40:00Z') // 한국 12/20 05:40
const pdf = new TextEncoder().encode('%PDF-1.4 서명본')

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const ENV = {
  TRAINING_PROVIDER: 'xapi', XAPI_LRS_URL: 'https://lrs.example.com/xapi', XAPI_LRS_KEY: 'lrs-key', XAPI_LRS_SECRET: 'lrs-secret', XAPI_COURSE_ID: 'https://lms.example.com/c/sec',
  PLEDGE_PROVIDER: 'docusign', DOCUSIGN_ACCOUNT_ID: 'acc', DOCUSIGN_INTEGRATION_KEY: 'ik', DOCUSIGN_USER_ID: 'uid',
  DOCUSIGN_PRIVATE_KEY: privateKey.export({ type: 'pkcs1', format: 'pem' }).toString(), DOCUSIGN_PLEDGE_SUBJECT: '정보보호 서약서',
}

type Fake = { xapi: { email: string; at: string }[]; envelopes: { id: string; email: string; at: string }[]; fail?: 'xapi' | 'docusign' }

function fake(s: Fake): SyncFetch {
  return async (req) => {
    const u = new URL(req.url)
    if (u.hostname === 'lrs.example.com') {
      if (s.fail === 'xapi') throw new SyncHttpError(503)
      // 동사 completed 에만 싣는다 — passed 는 빈 쪽
      const verb = u.searchParams.get('verb') ?? ''
      return { statements: verb.endsWith('/completed') ? s.xapi.map((x) => ({ actor: { mbox: `mailto:${x.email}` }, timestamp: x.at })) : [] }
    }
    if (req.url.endsWith('/oauth/token')) {
      if (s.fail === 'docusign') throw new SyncHttpError(400)
      return { access_token: 'tok' }
    }
    if (req.url.endsWith('/oauth/userinfo')) return { accounts: [{ account_id: 'acc', base_uri: 'https://demo.docusign.net' }] }
    if (req.url.includes('/documents/combined')) return pdf
    return {
      envelopes: s.envelopes.map((e) => ({
        envelopeId: e.id, status: 'completed', emailSubject: '[예시회사] 정보보호 서약서',
        recipients: { signers: [{ email: e.email, status: 'completed', recipientId: '1', signedDateTime: e.at }] },
      })),
      totalSetSize: String(s.envelopes.length), endPosition: String(s.envelopes.length - 1),
    }
  }
}

beforeEach(clean)
afterAll(async () => {
  await clean()
  await prisma.$disconnect()
})

async function seed() {
  const a = await createPerson(admin, { email: 'Haneul.Kim@example.com', name: '김하늘', orgId: null, jobRoleId: null })
  const b = await createPerson(admin, { email: 'seojun.lee@example.com', name: '이서준', orgId: null, jobRoleId: null })
  return { a, b }
}

describe('보안 교육 · 서약 자동 수집', () => {
  it('맞춘 사람에게 이수 · 서약 줄을 넣고, 건수만 이력에 남기고, 원장에 없는 이메일을 적는다', async () => {
    const { a, b } = await seed()
    const alert = vi.fn(async () => {})
    const r = await runTrainingSync(fake({
      xapi: [{ email: 'haneul.kim@example.com', at: '2026-12-18T01:00:00Z' }, { email: 'nobody@example.com', at: '2026-12-18T01:00:00Z' }],
      envelopes: [{ id: 'env-1', email: 'seojun.lee@example.com', at: '2026-12-17T02:00:00Z' }, { id: 'env-2', email: 'nobody@example.com', at: '2026-12-17T02:00:00Z' }],
    }), alert, NOW, ENV)
    expect(r.TRAINING).toEqual({ ok: true, received: 2, matched: 1, added: 1, unknown: 1 })
    expect(r.PLEDGE).toEqual({ ok: true, received: 2, matched: 1, added: 1, unknown: 1 })
    expect(alert).not.toHaveBeenCalled()

    const da = await getPersonDetail(admin, a.id)
    expect(da.security?.trainedOn).toBe('2026-12-18')
    expect(da.security?.trainedOrigin).toMatchObject({ source: 'SYNC', provider: 'XAPI' })
    const db = await getPersonDetail(admin, b.id)
    expect(db.security?.pledge).toMatchObject({ day: '2026-12-17', hasFile: true, origin: { source: 'SYNC', provider: 'DOCUSIGN' } })
    const f = await getPledgeFile(admin, b.id, db.security!.pledge!.id)
    expect(new TextDecoder().decode(f.bytes)).toBe('%PDF-1.4 서명본')

    const logs = await prisma.changeLog.findMany({ where: { type: { in: ['TRAINING_SYNC', 'PLEDGE_SYNC'] } }, orderBy: { type: 'asc' } })
    expect(logs.map((l) => [l.type, l.actorId, l.source])).toEqual([['PLEDGE_SYNC', null, 'collect'], ['TRAINING_SYNC', null, 'collect']])
    // 이메일 · 이름은 이력에 없다
    expect(JSON.stringify(logs)).not.toMatch(/example\.com|김하늘|이서준/)
    expect(await prisma.trainingSyncUnknown.findMany({ select: { kind: true, email: true, count: true }, orderBy: { kind: 'asc' } }))
      .toEqual([{ kind: 'TRAINING', email: 'nobody@example.com', count: 1 }, { kind: 'PLEDGE', email: 'nobody@example.com', count: 1 }])
  })

  it('다시 돌려도 같은 줄은 한 번만 — 원장에 없는 목록은 다시 쓰되 처음 보인 시각은 남는다', async () => {
    await seed()
    const s = fake({
      xapi: [{ email: 'haneul.kim@example.com', at: '2026-12-18T01:00:00Z' }, { email: 'nobody@example.com', at: '2026-12-18T01:00:00Z' }],
      envelopes: [{ id: 'env-1', email: 'seojun.lee@example.com', at: '2026-12-17T02:00:00Z' }],
    })
    await runTrainingSync(s, async () => {}, NOW, ENV)
    const first = await prisma.trainingSyncUnknown.findFirstOrThrow({ where: { kind: 'TRAINING' } })
    const later = new Date(NOW.getTime() + 86_400_000)
    const r = await runTrainingSync(s, async () => {}, later, ENV)
    expect(r.TRAINING).toMatchObject({ ok: true, added: 0 })
    expect(r.PLEDGE).toMatchObject({ ok: true, added: 0 })
    expect(await prisma.trainingCompletion.count()).toBe(1)
    expect(await prisma.securityPledge.count()).toBe(1)
    const again = await prisma.trainingSyncUnknown.findFirstOrThrow({ where: { kind: 'TRAINING' } })
    expect(again.firstSeenAt).toEqual(first.firstSeenAt)
    // 넣은 것이 없으면 이력도 없다
    expect(await prisma.changeLog.count({ where: { type: { in: ['TRAINING_SYNC', 'PLEDGE_SYNC'] } } })).toBe(2)
    // 다음 실행에서 보이지 않으면 목록에서 빠진다
    await runTrainingSync(fake({ xapi: [], envelopes: [] }), async () => {}, later, ENV)
    expect(await prisma.trainingSyncUnknown.count()).toBe(0)
  })

  it('퇴사자는 맞춘 수에만 세고 넣지 않는다', async () => {
    const { a } = await seed()
    await changePersonStatus(su, { id: a.id, status: 'LEFT', version: (await prisma.person.findUniqueOrThrow({ where: { id: a.id } })).version })
    const r = await runTrainingSync(fake({ xapi: [{ email: 'haneul.kim@example.com', at: '2026-12-18T01:00:00Z' }], envelopes: [] }), async () => {}, NOW, ENV)
    expect(r.TRAINING).toMatchObject({ matched: 1, added: 0 })
    expect(await prisma.trainingCompletion.count()).toBe(0)
  })

  it('실패하면 까닭 코드만 남기고 경보 한 줄 — 자격 글자는 어디에도 없다', async () => {
    await seed()
    const alert = vi.fn(async (_text: string) => {})
    const r = await runTrainingSync(fake({ xapi: [], envelopes: [], fail: 'xapi' }), alert, NOW, ENV)
    expect(r.TRAINING).toEqual({ ok: false, reason: 'HTTP' })
    expect(r.PLEDGE).toMatchObject({ ok: true })
    const run = await prisma.trainingSyncRun.findFirstOrThrow({ where: { kind: 'TRAINING' } })
    expect([run.ok, run.failReason]).toEqual([false, 'HTTP'])
    expect(alert).toHaveBeenCalledTimes(1)
    expect(alert.mock.calls[0]![0]).not.toMatch(/lrs-key|lrs-secret|lrs\.example\.com/)

    const r2 = await runTrainingSync(fake({ xapi: [], envelopes: [], fail: 'docusign' }), alert, NOW, ENV)
    expect(r2.PLEDGE).toEqual({ ok: false, reason: 'AUTH' })
  })

  it('공급자가 없으면 아무것도 하지 않는다', async () => {
    const r = await runTrainingSync(fake({ xapi: [], envelopes: [] }), async () => {}, NOW, {})
    expect(r).toEqual({ TRAINING: { skipped: 'no-provider' }, PLEDGE: { skipped: 'no-provider' } })
    expect(await prisma.trainingSyncRun.count()).toBe(0)
  })

  it('외부 연동 줄 — 최고 관리자 · 기능 켜짐일 때만, 실패 2일 넘으면 주황', async () => {
    await seed()
    expect(await getTrainingSyncLines(admin, NOW, ENV)).toBeNull()
    expect(await getTrainingSyncLines(asSuper('u-off'), NOW, ENV)).toBeNull()
    expect(await getTrainingSyncLines(su, NOW, ENV)).toEqual([
      { kind: 'TRAINING', state: 'NO_RUN', provider: 'XAPI' }, { kind: 'PLEDGE', state: 'NO_RUN', provider: 'DOCUSIGN' },
    ])
    expect(await getTrainingSyncLines(su, NOW, {})).toEqual([{ kind: 'TRAINING', state: 'NONE' }, { kind: 'PLEDGE', state: 'NONE' }])

    await runTrainingSync(fake({ xapi: [{ email: 'nobody@example.com', at: '2026-12-18T01:00:00Z' }], envelopes: [] }), async () => {}, NOW, ENV)
    // 실패가 이어진 날수는 첫 실패부터 오늘까지(PC 관리 프로그램 줄과 같다)
    await runTrainingSync(fake({ xapi: [], envelopes: [], fail: 'xapi' }), async () => {}, new Date(NOW.getTime() + 86_400_000), ENV)
    const later = new Date(NOW.getTime() + 4 * 86_400_000)
    const [t, p] = (await getTrainingSyncLines(su, later, ENV))!
    expect(t).toMatchObject({ state: 'FAILING', provider: 'XAPI', lastOkAt: NOW.toISOString(), days: 3, warn: true })
    expect(t!.state === 'FAILING' && t.unknown).toEqual([{ email: 'nobody@example.com', masked: expect.not.stringContaining('nobody'), firstSeenDay: '2026-12-20', count: 1 }])
    expect(p).toMatchObject({ state: 'OK', provider: 'DOCUSIGN', unknown: [] })
  })

  it('로그 점검 덧붙임 — 처음 보인 지 30일 넘은 이메일만, 기능이 꺼지면 null', async () => {
    await runTrainingSync(fake({ xapi: [{ email: 'nobody@example.com', at: '2026-12-18T01:00:00Z' }], envelopes: [] }), async () => {}, NOW, ENV)
    expect(await countStaleUnknownEmails(su, new Date(NOW.getTime() + 10 * 86_400_000))).toBeNull()
    expect(await countStaleUnknownEmails(su, new Date(NOW.getTime() + 31 * 86_400_000))).toEqual({ unknownEmails: 1 })
    expect(await countStaleUnknownEmails(asSuper('u-off'), new Date(NOW.getTime() + 31 * 86_400_000))).toBeNull()
  })

  it('실행 기록은 1년 뒤 지운다', async () => {
    await runTrainingSync(fake({ xapi: [], envelopes: [] }), async () => {}, NOW, ENV)
    expect((await runTrainingSyncCleanup(new Date(NOW.getTime() + 200 * 86_400_000))).deleted).toBe(0)
    expect((await runTrainingSyncCleanup(new Date(NOW.getTime() + 370 * 86_400_000))).deleted).toBe(2)
  })

  it('트랜잭션이 실패하면 받아 둔 서명본을 지운다', async () => {
    await seed()
    const store = fileStore()
    const put = vi.spyOn(store, 'put')
    const del = vi.spyOn(store, 'delete')
    const spy = vi.spyOn(prisma, '$transaction').mockRejectedValueOnce(new Error('tx'))
    await expect(runTrainingSync(fake({ xapi: [], envelopes: [{ id: 'env-9', email: 'seojun.lee@example.com', at: '2026-12-17T02:00:00Z' }] }), async () => {}, NOW,
      { ...ENV, TRAINING_PROVIDER: '' })).rejects.toThrow('tx')
    spy.mockRestore()
    expect(put).toHaveBeenCalledTimes(1)
    expect(del).toHaveBeenCalledWith(put.mock.calls[0]![0])
    expect(await prisma.securityPledge.count()).toBe(0)
    put.mockRestore(); del.mockRestore()
  })
})
