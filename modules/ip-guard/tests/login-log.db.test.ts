// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 로그인 이력 화면 — 요약 카드 넷(최근 7일) · 결과 버튼 다섯 · 없는 아이디 꼬리표 · 등록되지 않은 아이디 가림(03-decisions 13-41 · 13-42).
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import { NotFound } from '@/core/domain/errors'
import { kstDayStart, kstToday, shiftDays } from '@/core/domain/day'
import { asCtx, asSuper, asUser } from '@/tests/ctx'
import { countLoginFilters, countLoginWeek, listLoginLogs } from '../service'

const sup = asSuper('u-super')
const IP = '203.0.113.7'

/** 이 파일이 만든 로그인 계정의 id 앞머리 — `cleanDb` 는 로그인 계정 표를 비우지 않으므로 직접 지운다 */
const MINE = 'u-loginlog-'
/** 이 파일의 예시 이메일 도메인 — 다른 테스트 파일의 계정과 겹치지 않게 */
const D = 'loginlog.example'
const dropMine = () => prisma.user.deleteMany({
  where: { OR: [{ id: { startsWith: MINE } }, { email: { endsWith: `@${D}` } }, { id: { in: ['u-a', 'u-later'] } }] },
})

beforeEach(async () => { await cleanDb(); await dropMine() })
afterAll(async () => { await cleanDb(); await dropMine(); await prisma.$disconnect() })

/** 로그인 계정 하나(가짜 예시 값). id 는 앞머리를 붙여 돌려준다 */
async function account(id: string, name: string, email: string): Promise<string> {
  const full = `${MINE}${id}`
  await prisma.user.create({ data: { id: full, name, email, emailVerified: false } })
  return full
}

type Row = { result: 'SUCCESS' | 'FAIL' | 'BLOCKED'; userId?: string; attemptedId?: string; failReason?: string; at?: Date; ip?: string }
async function log(...rows: Row[]) {
  for (const r of rows) await prisma.loginLog.create({ data: { ip: IP, ...r } })
}

describe('계정 칸 · 결과 꼬리표(13-42)', () => {
  it('로그인한 줄은 계정의 이름 · 이메일, 실패 줄은 입력한 아이디가 지금 있는 계정이면 그 계정(대소문자 무시) · 아니면 가린 값', async () => {
    const ua = await account('a', '가나다', `gana@${D}`)
    await log(
      { result: 'SUCCESS', userId: ua },
      { result: 'FAIL', attemptedId: '  GANA@LoginLog.Example ', failReason: 'INVALID_EMAIL_OR_PASSWORD' },
      { result: 'FAIL', attemptedId: `stranger@${D}`, failReason: 'INVALID_EMAIL_OR_PASSWORD' },
      { result: 'FAIL', attemptedId: 'oops-typed-a-password', failReason: 'INVALID_EMAIL_OR_PASSWORD' },
      { result: 'BLOCKED', userId: ua, failReason: 'IP_NOT_ALLOWED' },
      { result: 'BLOCKED', userId: ua, failReason: 'ACCOUNT_LOCKED' },
    )
    const rows = await listLoginLogs(sup)
    const by = (tag: string) => rows.filter((r) => r.tag === tag)
    const me = { name: '가나다', email: `gana@${D}` }
    expect(by('SUCCESS')).toEqual([expect.objectContaining({ account: me, maskedId: null })])
    expect(by('WRONG_PASSWORD')).toEqual([expect.objectContaining({ account: me, maskedId: null })])
    expect(by('UNKNOWN_ID').map((r) => [r.account, r.maskedId]).sort()).toEqual([[null, 'oop***'], [null, `str***@${D}`]])
    expect(by('IP_NOT_ALLOWED')).toEqual([expect.objectContaining({ account: me })])
    expect(by('ACCOUNT_LOCKED')).toEqual([expect.objectContaining({ account: me })])
  })

  it('입력한 아이디 원문은 화면 dto 어디에도 없다 — 칸도 값도(절대 규칙 9 의 예외는 DB 안뿐)', async () => {
    await log(
      { result: 'FAIL', attemptedId: 'secret-person@corp.example', failReason: 'INVALID_EMAIL_OR_PASSWORD' },
      { result: 'FAIL', attemptedId: 'Hunter2!pw', failReason: 'INVALID_EMAIL_OR_PASSWORD' },
    )
    const rows = await listLoginLogs(sup)
    const text = JSON.stringify(rows)
    expect(text).not.toContain('secret-person')
    expect(text).not.toContain('Hunter2')
    expect(rows.every((r) => !('attemptedId' in r))).toBe(true)
    expect(rows.map((r) => r.maskedId).sort()).toEqual(['Hun***', 'sec***@corp.example'])
  })

  it('아이디를 비운 시도는 가린 값도 없다(null) — 화면이 "—" 로 보인다', async () => {
    await log(
      { result: 'FAIL', attemptedId: '', failReason: 'INVALID_EMAIL_OR_PASSWORD' },
      { result: 'FAIL', attemptedId: '   ', failReason: 'INVALID_EMAIL_OR_PASSWORD' },
      { result: 'FAIL', failReason: 'INVALID_EMAIL_OR_PASSWORD' },
    )
    const rows = await listLoginLogs(sup)
    expect(rows.map((r) => [r.account, r.maskedId, r.tag])).toEqual([
      [null, null, 'UNKNOWN_ID'], [null, null, 'UNKNOWN_ID'], [null, null, 'UNKNOWN_ID'],
    ])
  })

  it('파기 · 이름 변경으로 계정이 바뀌면 그때의 계정으로 대조한다 — 저장하지 않는다', async () => {
    await log({ result: 'FAIL', attemptedId: `later@${D}`, failReason: 'INVALID_EMAIL_OR_PASSWORD' })
    expect((await listLoginLogs(sup))[0]!.tag).toBe('UNKNOWN_ID')
    await account('later', '나중', `later@${D}`)
    expect((await listLoginLogs(sup))[0]).toMatchObject({ tag: 'WRONG_PASSWORD', account: { name: '나중' } })
  })
})

describe('결과 버튼 다섯 · 건수(13-42, screens "필터 버튼")', () => {
  async function seed() {
    const ua = await account('a', '가', `a@${D}`)
    const old = new Date(Date.now() - 30 * 86_400_000)
    await log(
      { result: 'SUCCESS', userId: ua },
      { result: 'SUCCESS', userId: ua, at: old },
      { result: 'FAIL', attemptedId: `a@${D}`, failReason: 'INVALID_EMAIL_OR_PASSWORD' },
      { result: 'FAIL', attemptedId: `nobody@${D}`, failReason: 'INVALID_EMAIL_OR_PASSWORD' },
      { result: 'BLOCKED', userId: ua, failReason: 'IP_NOT_ALLOWED' },
      { result: 'BLOCKED', userId: ua, failReason: 'ACCOUNT_LOCKED', at: old },
    )
  }

  it('비밀번호 틀림은 실패 전부("없는 아이디" 도 든다), 거부는 까닭으로 가르고, 여럿 고르면 OR', async () => {
    await seed()
    const tags = async (results: Parameters<typeof listLoginLogs>[1]) => (await listLoginLogs(sup, results)).map((r) => r.tag).sort()
    expect(await tags({ results: ['FAIL'] })).toEqual(['UNKNOWN_ID', 'WRONG_PASSWORD'])
    expect(await tags({ results: ['IP_NOT_ALLOWED'] })).toEqual(['IP_NOT_ALLOWED'])
    expect(await tags({ results: ['ACCOUNT_LOCKED'] })).toEqual(['ACCOUNT_LOCKED'])
    expect(await tags({ results: ['SUCCESS', 'ACCOUNT_LOCKED'] })).toEqual(['ACCOUNT_LOCKED', 'SUCCESS', 'SUCCESS'])
    expect(await tags({})).toHaveLength(6)
  })

  it('버튼 건수는 남은 기록 전부, 버튼 하나만 골랐을 때의 수와 같다', async () => {
    await seed()
    const counts = await countLoginFilters(sup)
    expect(counts).toEqual({ all: 6, total: 6, SUCCESS: 2, FAIL: 2, IP_NOT_ALLOWED: 1, ACCOUNT_LOCKED: 1 })
    for (const f of ['SUCCESS', 'FAIL', 'IP_NOT_ALLOWED', 'ACCOUNT_LOCKED'] as const) {
      expect((await listLoginLogs(sup, { results: [f] })).length).toBe(counts[f])
    }
  })
})

describe('IP 필터 — 한 주소와 정확히 같은 줄만(03-decisions 13-163 · 리뷰 R-69)', () => {
  /** 다른 IP — 같은 앞부분(`203.0.113.`)이라 앞부분 맞춤 · 대역으로 걸면 섞인다 */
  const OTHER = '203.0.113.70'

  async function seed() {
    const ua = await account('a', '가나다', `gana@${D}`)
    await log(
      { result: 'SUCCESS', userId: ua },
      { result: 'FAIL', attemptedId: `stranger@${D}`, failReason: 'INVALID_EMAIL_OR_PASSWORD' },
      { result: 'BLOCKED', userId: ua, failReason: 'IP_NOT_ALLOWED' },
      { result: 'SUCCESS', userId: ua, ip: OTHER },
      { result: 'FAIL', attemptedId: `gana@${D}`, failReason: 'INVALID_EMAIL_OR_PASSWORD', ip: OTHER },
    )
  }

  it('고른 IP 의 줄만 나온다 — 다른 IP(앞부분이 같아도)는 빠지고, 결과 버튼과 함께 걸린다(AND)', async () => {
    await seed()
    const mine = await listLoginLogs(sup, { ip: IP })
    expect(mine.map((r) => r.ip)).toEqual([IP, IP, IP])
    expect(mine.map((r) => r.tag).sort()).toEqual(['IP_NOT_ALLOWED', 'SUCCESS', 'UNKNOWN_ID'])
    expect((await listLoginLogs(sup, { ip: OTHER })).map((r) => r.tag).sort()).toEqual(['SUCCESS', 'WRONG_PASSWORD'])
    // 결과 버튼과 함께 — 이 IP 의 비밀번호 틀림만
    const fails = await listLoginLogs(sup, { results: ['FAIL'], ip: IP })
    expect(fails.map((r) => [r.ip, r.tag])).toEqual([[IP, 'UNKNOWN_ID']])
    // 계정 칸 가림 규칙은 거른 줄에도 그대로 — 지금 없는 아이디는 가린 값만
    expect(fails[0]).toMatchObject({ account: null, maskedId: `str***@${D}` })
  })

  it('결과 버튼 건수 · 요약 띠도 그 IP 안에서 센다 — "전체" 도 그 IP, total 은 IP 와 상관없이 전부', async () => {
    await seed()
    expect(await countLoginFilters(sup, { ip: IP })).toEqual({ all: 3, total: 5, SUCCESS: 1, FAIL: 1, IP_NOT_ALLOWED: 1, ACCOUNT_LOCKED: 0 })
    expect(await countLoginFilters(sup, { ip: OTHER })).toEqual({ all: 2, total: 5, SUCCESS: 1, FAIL: 1, IP_NOT_ALLOWED: 0, ACCOUNT_LOCKED: 0 })
    expect(await countLoginFilters(sup, { ip: '198.51.100.1' })).toMatchObject({ all: 0, total: 5 })
    expect(await countLoginWeek(sup, { ip: IP })).toMatchObject({ SUCCESS: 1, FAIL: 1, IP_NOT_ALLOWED: 1, ACCOUNT_LOCKED: 0 })
    expect(await countLoginWeek(sup)).toMatchObject({ SUCCESS: 2, FAIL: 2, IP_NOT_ALLOWED: 1 })
  })

  it('IPv4 한 주소가 아니면 걸지 않는다 — 창구도 다시 본다(대역 · 앞부분 · 꾸민 값은 전체)', async () => {
    await seed()
    for (const bad of ['203.0.113.0/24', '203.0.113', '203.0.113.', "203.0.113.7' OR '1'='1", ' 203.0.113.7', '', null]) {
      expect((await listLoginLogs(sup, { ip: bad })).length, String(bad)).toBe(5)
      expect(await countLoginFilters(sup, { ip: bad })).toMatchObject({ all: 5, total: 5 })
    }
  })
})

describe('요약 카드 넷 — 최근 7일(오늘 포함, 한국 날짜, 13-41)', () => {
  it('7일 안의 시도만 센다 — 6일 앞 00:00(KST)부터, 그 앞은 빠진다. 기간은 내보내기 단추가 쓴다', async () => {
    const today = kstToday()
    const first = shiftDays(today, -6)
    await log(
      { result: 'SUCCESS', userId: 'u-x' },
      { result: 'SUCCESS', userId: 'u-x', at: kstDayStart(first) },
      { result: 'SUCCESS', userId: 'u-x', at: new Date(kstDayStart(first).getTime() - 1) },
      { result: 'FAIL', attemptedId: `x@${D}`, failReason: 'INVALID_EMAIL_OR_PASSWORD' },
      { result: 'BLOCKED', userId: 'u-x', failReason: 'IP_NOT_ALLOWED' },
      { result: 'BLOCKED', userId: 'u-x', failReason: 'ACCOUNT_LOCKED', at: new Date(Date.now() - 10 * 86_400_000) },
    )
    expect(await countLoginWeek(sup)).toEqual({ SUCCESS: 2, FAIL: 1, IP_NOT_ALLOWED: 1, ACCOUNT_LOCKED: 0, from: first, to: today })
  })
})

describe('권한 — 로그인 이력 조회(07-permissions)', () => {
  it('login_log 조회가 없으면 표 · 카드 · 버튼 건수 모두 NotFound', async () => {
    for (const ctx of [asUser('u-user'), asCtx('u-ad', { asset: 3, export: 2 })]) {
      await expect(listLoginLogs(ctx)).rejects.toThrow(NotFound)
      await expect(countLoginWeek(ctx)).rejects.toThrow(NotFound)
      await expect(countLoginFilters(ctx)).rejects.toThrow(NotFound)
      // IP 필터를 걸어도 같다 — 걸러 보는 길로 권한을 비켜 가지 않는다(리뷰 R-69)
      await expect(listLoginLogs(ctx, { ip: IP })).rejects.toThrow(NotFound)
      await expect(countLoginWeek(ctx, { ip: IP })).rejects.toThrow(NotFound)
      await expect(countLoginFilters(ctx, { ip: IP })).rejects.toThrow(NotFound)
    }
    const reader = asCtx('u-reader', { login_log: 1 })
    expect(await countLoginFilters(reader)).toMatchObject({ all: 0 })
  })
})
