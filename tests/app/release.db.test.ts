// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 업데이트 확인 · 설치 버전(05-operations "버전 내기와 업데이트 확인", 03-decisions 13-315 · 리뷰 R-267).
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import { asCtx, asSuper } from '@/tests/ctx'
import { APP_VERSION } from '@/core/infra/app-version'
import { SECURITY_MARK } from '@/core/domain/release'
import { checkReleases, type ReleaseFetch } from '@/core/app/release'
import { canSeeSecurityUpdate, releaseHead, securityUpdateLate } from '@/core/app/release/read'
import { installOf, recordDeploy } from '@/core/app/record/deploy-record'

const [maj, min] = APP_VERSION.split('.').map(Number) as [number, number]
const NEXT = `${maj}.${min + 1}.0`
const AFTER = `${maj}.${min + 2}.0`
const now = new Date('2026-12-22T00:00:00Z')

const rel = (v: string, at: string, security = false) => ({ tag_name: `v${v}`, published_at: at, body: security ? `${SECURITY_MARK}\n# v${v}` : `# v${v}`, draft: false, prerelease: false })
const ok = (list: unknown): ReleaseFetch => async () => new Response(JSON.stringify(list), { status: 200 })
const fail: ReleaseFetch = async () => { throw new Error('ECONNRESET') }
const calls: { url: string; init: RequestInit }[] = []
const spy = (list: unknown): ReleaseFetch => async (url, init) => { calls.push({ url, init }); return ok(list)(url, init) }

const saved = process.env.UPDATE_CHECK
beforeEach(async () => { await cleanDb(); calls.length = 0; delete process.env.UPDATE_CHECK })
afterEach(() => { if (saved === undefined) delete process.env.UPDATE_CHECK; else process.env.UPDATE_CHECK = saved })
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

describe('checkReleases — 하루 한 번, 보내는 값 없이', () => {
  it('기본 저장소의 공개 목록만 부른다 — 토큰 · 설치 버전을 싣지 않는다', async () => {
    expect(await checkReleases(spy([rel(NEXT, '2026-12-20T00:00:00Z')]), now)).toEqual({ ok: true, count: 1 })
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe('https://api.github.com/repos/kgg1226/K-ITAM/releases?per_page=50')
    const h = calls[0]!.init.headers as Record<string, string>
    expect(Object.keys(h).sort()).toEqual(['accept', 'user-agent', 'x-github-api-version'])
    expect(h['user-agent']).toBe('K-ITAM')
    expect(JSON.stringify(calls[0])).not.toContain(APP_VERSION)
  })

  it('UPDATE_CHECK=off 면 부르지도 기록하지도 않는다 · 다른 저장소 이름이면 그곳을 읽는다', async () => {
    process.env.UPDATE_CHECK = 'off'
    expect(await checkReleases(spy([]), now)).toEqual({ skipped: 'off' })
    expect(calls).toHaveLength(0)
    expect(await prisma.releaseCheck.count()).toBe(0)
    process.env.UPDATE_CHECK = 'example-org/k-itam-fork'
    await checkReleases(spy([]), now)
    expect(calls[0]!.url).toContain('/repos/example-org/k-itam-fork/releases')
  })

  it('실패하면 목록은 그대로, 실패 시각은 처음 것만 — 다시 성공하면 비운다', async () => {
    await checkReleases(ok([rel(NEXT, '2026-12-20T00:00:00Z')]), new Date('2026-12-20T00:00:00Z'))
    expect(await checkReleases(fail, new Date('2026-12-21T00:00:00Z'))).toEqual({ ok: false })
    expect(await checkReleases(async () => new Response('{"message":"rate"}', { status: 403 }), new Date('2026-12-22T00:00:00Z'))).toEqual({ ok: false })
    let row = await prisma.releaseCheck.findUniqueOrThrow({ where: { id: 1 } })
    expect(row.failSince?.toISOString()).toBe('2026-12-21T00:00:00.000Z')
    expect(row.okAt?.toISOString()).toBe('2026-12-20T00:00:00.000Z')
    expect(row.releases).toEqual([{ version: NEXT, publishedAt: '2026-12-20T00:00:00.000Z', security: false }])
    await checkReleases(ok([]), new Date('2026-12-23T00:00:00Z'))
    row = await prisma.releaseCheck.findUniqueOrThrow({ where: { id: 1 } })
    expect(row.failSince).toBeNull()
    expect(await prisma.releaseCheck.count()).toBe(1)
  })
})

describe('releaseHead — 관리자 설정 머리', () => {
  it('설치 날짜 = 지금 버전의 첫 성공 배포, 커밋 7자', async () => {
    await recordDeploy({ commit: 'a'.repeat(40), pr: null, result: 'FAIL', restored: true, stage: 'HEALTH' }, new Date('2026-12-18T00:00:00Z'))
    await recordDeploy({ commit: 'b'.repeat(40), pr: 12, result: 'OK', restored: false, stage: null }, new Date('2026-12-19T00:00:00Z'))
    await recordDeploy({ commit: 'c'.repeat(40), pr: 13, result: 'OK', restored: false, stage: null }, new Date('2026-12-20T00:00:00Z'))
    await recordDeploy({ commit: 'd'.repeat(40), pr: 14, result: 'OK', restored: false, stage: null }, new Date('2026-12-17T00:00:00Z'), '0.0.1')
    expect(await installOf(APP_VERSION)).toEqual({ at: new Date('2026-12-19T00:00:00Z'), commit: 'b'.repeat(40) })
    const h = await releaseHead(now)
    expect([h.version, h.installedAt, h.commit]).toEqual([APP_VERSION, '2026-12-19T00:00:00.000Z', 'bbbbbbb'])
  })

  it('상태 넷 — 기록 없음 · 정상(새 버전) · 실패 n일(2일 넘으면 경고) · 꺼짐', async () => {
    expect((await releaseHead(now)).check).toEqual({ state: 'NO_RUN' })
    await checkReleases(ok([rel(NEXT, '2026-12-20T00:00:00Z')]), new Date('2026-12-21T23:30:00Z'))
    expect((await releaseHead(now)).check).toEqual({ state: 'OK', latest: NEXT, checkedAt: '2026-12-21T23:30:00.000Z', newer: { version: NEXT, publishedAt: '2026-12-20T00:00:00.000Z' } })
    await checkReleases(fail, new Date('2026-12-19T23:30:00Z')) // 한국 12/20
    expect((await releaseHead(new Date('2026-12-21T23:30:00Z'))).check).toMatchObject({ state: 'FAILING', days: 2, warn: false })
    expect((await releaseHead(new Date('2026-12-22T23:30:00Z'))).check).toMatchObject({ state: 'FAILING', days: 3, warn: true, newer: { version: NEXT } })
    process.env.UPDATE_CHECK = 'off'
    expect((await releaseHead(now)).check).toEqual({ state: 'OFF' })
  })
})

describe('오늘 할 일 "보안 업데이트 미적용" — 최고 관리자만', () => {
  it('보안 표시 버전이 공개 7일을 넘으면 가장 오래된 것과 날수', async () => {
    await checkReleases(ok([rel(AFTER, '2026-12-20T00:00:00Z', true), rel(NEXT, '2026-12-10T00:00:00Z', true)]), now)
    expect(await securityUpdateLate(now)).toEqual({ version: NEXT, days: 12 })
    await checkReleases(ok([rel(NEXT, '2026-12-10T00:00:00Z')]), now)
    expect(await securityUpdateLate(now)).toBeNull()
  })
  it('최고 관리자가 아니거나 끈 설치처는 보지 않는다', async () => {
    expect(canSeeSecurityUpdate(asSuper('u-s'))).toBe(true)
    expect(canSeeSecurityUpdate(asCtx('u-a', {}))).toBe(false)
    process.env.UPDATE_CHECK = 'off'
    expect(canSeeSecurityUpdate(asSuper('u-s'))).toBe(false)
    expect(await securityUpdateLate(now)).toBeNull()
  })
})
