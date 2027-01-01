// 입력 글자의 정규화(rulebook 03-service "입력 글자의 정규화", 03-decisions 13-436 · 리뷰 R-395) — 지적 표의 여섯 경우와 비밀번호.
// DB 를 쓰는 테스트다. api 는 로그인 대신 최고 관리자 문맥으로 부른다. 테스트는 층 검사의 예외라 여러 모듈의 api · service 를 직접 부른다.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import { hashPassword } from '@/lib/password'
import { createAttachment, getAttachmentFile, listAttachments, registerAsset } from '@/modules/lifecycle/service'
import { createJobRole, createOrg, getPeopleImportPreview } from '@/modules/directory/service'
import { POST as assetsPost, GET as assetsGet } from '@/modules/lifecycle/api/assets'
import { POST as orgsPost } from '@/modules/directory/api/orgs'
import { POST as peoplePost, GET as peopleGet } from '@/modules/directory/api/people'
import { POST as softwarePost, GET as softwareGet } from '@/modules/account/api/software'
import { asSuper } from '@/tests/ctx'

vi.mock('@/core/auth/require-ctx', async () => {
  const t = await import('@/tests/ctx')
  return { requireCtx: async () => t.asSuper('u-norm') }
})

const op = asSuper('u-norm')
const nfd = (s: string) => s.normalize('NFD')
const ORIGIN = 'http://localhost:3000'
const post = (fn: (req: Request) => Promise<Response>, path: string, body: unknown) =>
  fn(new Request(`${ORIGIN}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN }, body: JSON.stringify(body) }))
const get = (fn: (req: Request) => Promise<Response>, path: string) => fn(new Request(`${ORIGIN}${path}`))
const blank = {
  classId: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
} as const

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

describe('지적 표의 여섯 경우', () => {
  it('① 분리형 이름의 계약서 · 첨부는 결합형으로 저장 · 다운로드된다', async () => {
    const a = await registerAsset(op, { ...blank, name: '노트북', serial: null })
    const { id } = await createAttachment(op, { target: { assetId: a.id }, filename: nfd('계약서 사본.pdf'), bytes: new TextEncoder().encode('%PDF') })
    expect((await listAttachments(op, { assetId: a.id })).map((x) => x.filename)).toEqual(['계약서 사본.pdf'])
    expect((await getAttachmentFile(op, id)).filename).toBe('계약서 사본.pdf')
  })

  it('② 같은 이름의 조직 · 소프트웨어를 분리형으로 등록하면 409', async () => {
    expect((await post(orgsPost, '/api/directory/orgs', { parentId: null, name: '경영지원팀' })).status).toBe(201)
    expect((await post(orgsPost, '/api/directory/orgs', { parentId: null, name: nfd('경영지원팀') })).status).toBe(409)
    const sw = { vendor: null, type: 'SAAS', note: null }
    expect((await post(softwarePost, '/api/account/software', { ...sw, name: '문서함' })).status).toBe(201)
    expect((await post(softwarePost, '/api/account/software', { ...sw, name: nfd('문서함') })).status).toBe(409)
    expect(await prisma.org.count()).toBe(1)
    expect(await prisma.software.count()).toBe(1)
  })

  it('③ 분리형으로 등록한 자산 · 임직원을 결합형으로, 결합형 자산을 분리형으로 검색한다', async () => {
    expect((await post(assetsPost, '/api/lifecycle/assets', { ...blank, name: nfd('회의실 노트북'), serial: null })).status).toBe(201)
    expect((await prisma.asset.findFirstOrThrow()).name).toBe('회의실 노트북')
    await registerAsset(op, { ...blank, name: '창고 모니터', serial: null })
    const names = async (q: string) =>
      ((await (await get(assetsGet, `/api/lifecycle/assets?q=${encodeURIComponent(q)}`)).json()) as { name: string }[]).map((r) => r.name)
    expect(await names('회의실')).toEqual(['회의실 노트북'])
    expect(await names(nfd('창고'))).toEqual(['창고 모니터'])
    const sw = await (await get(softwareGet, `/api/account/software?q=${encodeURIComponent(nfd('없는'))}`)).json()
    expect(sw).toEqual([])

    const res = await post(peoplePost, '/api/directory/people', { email: 'norm-a@example.com', name: nfd('한가람'), orgId: null, jobRoleId: null })
    expect(res.status).toBe(201)
    const pick = async (q: string) =>
      ((await (await get(peopleGet, `/api/directory/people?pick=assignable&q=${encodeURIComponent(q)}`)).json()) as { rows: { name: string }[] })
        .rows.map((p) => p.name)
    expect(await pick('한가람')).toEqual(['한가람'])
    expect(await pick(nfd('가람'))).toEqual(['한가람'])
  })

  it('④ 분리형 조직 이름이 있는 임직원 CSV 도 조직을 찾는다', async () => {
    await createOrg(op, { parentId: null, name: '연구소' })
    await createJobRole(op, { name: '연구원', cia: { c: 1, i: 1, a: 1 } })
    const csv = `\uFEFF이름,이메일,조직,직책,직무\r\n${nfd('나무늘')},norm-csv@example.com,${nfd('연구소')},,${nfd('연구원')}\r\n`
    const preview = await getPeopleImportPreview(op, new TextEncoder().encode(csv))
    expect(preview.errors.flatMap((e) => e.reasons).filter((r) => r.includes('조직'))).toEqual([])
    expect(preview.counts.created).toBe(1)
  })

  it('⑤ 시리얼 끝의 폭 없는 공백 · 이름의 줄바꿈 없는 공백', async () => {
    expect((await post(assetsPost, '/api/lifecycle/assets', { ...blank, name: '업무\u00A0노트북', serial: 'SN-395' })).status).toBe(201)
    expect((await post(assetsPost, '/api/lifecycle/assets', { ...blank, name: '다른 노트북', serial: 'SN-395\u200B' })).status).toBe(409)
    expect(await prisma.asset.count()).toBe(1)
    const rows = (await (await get(assetsGet, `/api/lifecycle/assets?q=${encodeURIComponent('업무 노트북')}`)).json()) as { name: string }[]
    expect(rows.map((r) => r.name)).toEqual(['업무 노트북'])
  })

  it('⑥ 200자를 넘는 파일 이름은 확장자를 유지하고 잘라 받는다 — 결합형 201자 · 분리형 한글 80자', async () => {
    const a = await registerAsset(op, { ...blank, name: '노트북', serial: null })
    const pdf = new TextEncoder().encode('%PDF')
    for (const filename of [`${'가'.repeat(197)}.pdf`, nfd(`${'한'.repeat(80)}.pdf`)]) {
      const { id } = await createAttachment(op, { target: { assetId: a.id }, filename, bytes: pdf })
      const stored = (await getAttachmentFile(op, id)).filename
      expect(stored.length).toBeLessThanOrEqual(200)
      expect(stored.endsWith('.pdf')).toBe(true)
    }
  })
})

describe('비밀번호는 정규화하지 않는다', () => {
  const USER = 'u-norm-pw'
  const EMAIL = 'norm-pw@example.com'
  /** 분리형 한글과 폭 없는 공백이 든 비밀번호 — 정규화하면 저장한 해시와 달라진다 */
  const PW = `${nfd('비밀번호')}\u200B-kettle-2026`

  beforeEach(async () => {
    const hash = await hashPassword(PW)
    await prisma.user.upsert({
      where: { id: USER },
      create: { id: USER, name: '비밀번호 정규화 테스트', email: EMAIL, role: 'USER' },
      update: { role: 'USER', mustChangePassword: false },
    })
    await prisma.account.upsert({
      where: { id: `${USER}-cred` },
      create: { id: `${USER}-cred`, accountId: USER, providerId: 'credential', userId: USER, password: hash },
      update: { password: hash },
    })
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(Date.UTC(2026, 11, 22) + Math.floor(Math.random() * 1000) * 3_600_000))
  })
  afterEach(() => { vi.useRealTimers() })

  it('분리형 글자가 있는 비밀번호로 로그인된다', async () => {
    const { auth } = await import('@/lib/auth')
    const r = await auth.api.signInEmail({ body: { email: EMAIL, password: PW } })
    expect(r.user.id).toBe(USER)
  })
})
