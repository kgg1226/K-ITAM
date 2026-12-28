// 의견 보내기 · 의견함(03-flows 24, 03-decisions 13-71 · 13-75 · 13-111 ~ 13-115, 리뷰 R-46). DB 를 쓰는 테스트다.
// 테스트는 층 검사의 예외라 다른 모듈의 service 와 표를 직접 써서 밑자료를 만든다. 이름 · 이메일 · 번호는 모두 지어낸 것이다.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict, Invalid, NotFound } from '@/core/domain/errors'
import { registerAsset } from '@/modules/lifecycle/service'
import { createPerson } from '@/modules/directory/service'
import {
  createFeedback, getFeedback, getFeedbackBundle, getFeedbackInbox, getFeedbackIssuePreview, registerFeedbackIssue, runFeedbackCleanup,
  updateFeedbackIssue, updateFeedbackStatus,
} from '../service'
import { OLD_ADMIN, asCtx, asSuper, asUser } from '@/tests/ctx'
import { APP_VERSION } from '@/core/infra/app-version'

const tag = `r46-${Date.now().toString(36)}`
const admin: Ctx = asCtx(`${tag}-ad`, OLD_ADMIN)
const su: Ctx = asSuper(`${tag}-su`)
const REPO = 'example-owner/example-repo'
const repoBefore = process.env.FEEDBACK_REPO

async function users() {
  await prisma.user.create({ data: { id: `${tag}-su`, name: '최고관', email: `${tag}-root@example.com`, role: 'SUPERADMIN' } })
  await prisma.user.create({ data: { id: `${tag}-w`, name: '한지우', email: `${tag}-writer@example.com`, role: 'USER' } })
}

/** 적은 사람 — 직무가 있는 임직원과 이어진 로그인 계정 */
async function writer(): Promise<Ctx> {
  const role = await prisma.jobRole.create({ data: { name: `인사 담당 ${tag}` } })
  const p = await createPerson(admin, { email: `${tag}-jiwoo@example.com`, name: '한지우', orgId: null, jobRoleId: role.id })
  return asUser(`${tag}-w`, p.id)
}

const send = (ctx: Ctx, over: Partial<Parameters<typeof createFeedback>[1]> = {}) =>
  createFeedback(ctx, { kind: 'BUG', title: '대시보드 월 환산이 ₩0', happened: '계약을 넣었는데 ₩0 입니다.', expected: null, screenPath: '/ko/dashboard?x=1', ...over })

const inboxOf = (userId: string) =>
  prisma.notificationInbox.findMany({ where: { userId }, select: { notification: { select: { kind: true, title: true, body: true, href: true } } } })

/** GitHub 공개 API 는 이 테스트에서 부르지 않는다 — 가짜 답(기본: 빈 검색). 부른 주소를 남긴다(13-131 · 리뷰 R-55) */
let github: { url: string }[] = []
function fakeGithub(answer: (url: string) => Response = () => Response.json({ items: [] })) {
  github = []
  vi.stubGlobal('fetch', vi.fn(async (url: string) => { github.push({ url }); return answer(url) }))
}

beforeEach(async () => {
  fakeGithub()
  await cleanDb()
  await prisma.user.deleteMany({ where: { id: { startsWith: tag } } })
  await prisma.jobRole.deleteMany({ where: { name: { endsWith: tag } } })
  await users()
})
afterEach(() => {
  vi.unstubAllGlobals()
  if (repoBefore === undefined) delete process.env.FEEDBACK_REPO
  else process.env.FEEDBACK_REPO = repoBefore
})
afterAll(async () => {
  await cleanDb()
  await prisma.user.deleteMany({ where: { id: { startsWith: tag } } })
  await prisma.jobRole.deleteMany({ where: { name: { endsWith: tag } } })
  await prisma.$disconnect()
})

describe('보내기 — 로그인한 누구나(03-flows 24)', () => {
  it('접수로 한 줄 · 적은 때의 직무 · 다듬은 화면 경로 · 변경 이력에는 글을 싣지 않는다', async () => {
    const w = await writer()
    const { id, no } = await send(w)
    const row = await prisma.feedback.findUniqueOrThrow({ where: { id } })
    expect(row).toMatchObject({ no, status: 'RECEIVED', writerUserId: w.userId, writerJob: `인사 담당 ${tag}`, screenPath: '/dashboard', rejectReason: null })
    const log = await prisma.changeLog.findFirstOrThrow({ where: { entity: 'feedback', entityId: id } })
    expect(log).toMatchObject({ type: 'FEEDBACK_SUBMITTED', label: `의견 #${no}`, action: 'CREATE', actorId: w.userId })
    expect(JSON.stringify(log.after)).not.toContain('₩0')
  })

  it('새 의견 알림은 최고 관리자에게 — 본문은 종류 · 번호만, 누르면 그 의견', async () => {
    const { id, no } = await send(await writer())
    const got = (await inboxOf(`${tag}-su`)).map((r) => r.notification)
    expect(got).toEqual([{ kind: 'FEEDBACK_NEW', title: `새 의견 #${no} — 버그`, body: expect.any(String), href: `/feedback?id=${id}` }])
    expect(got[0]!.body).not.toContain('대시보드')
    // 조사는 번호가 아니라 고정된 말 "의견" 에(13-171 ④ · 리뷰 R-82 나)
    expect(got[0]!.body).toBe(`의견(#${no} · 버그)이 들어왔습니다. 의견함에서 확인하십시오.`)
    expect(await inboxOf(`${tag}-w`)).toEqual([])
  })

  it('보안 의견은 FEEDBACK_SECURITY — 최고 관리자 전원', async () => {
    const { no } = await send(asUser(`${tag}-w`), { kind: 'SECURITY', title: '다른 조직 이메일이 보입니다' })
    expect((await inboxOf(`${tag}-su`)).map((r) => [r.notification.kind, r.notification.title, r.notification.body])).toEqual([[
      'FEEDBACK_SECURITY', `보안 의견 #${no} — 보안`, `보안 의견(#${no})이 들어왔습니다. 공개 이슈로 등록하지 않습니다 — 의견함에서 확인하십시오.`,
    ]])
  })

  it('칸이 비거나 길면 막는다 · 앱 밖 경로는 버린다 · 직무가 없으면 비운다', async () => {
    await expect(send(asUser(`${tag}-w`), { title: '  ' })).rejects.toThrow(Invalid)
    await expect(send(asUser(`${tag}-w`), { happened: 'x'.repeat(2001) })).rejects.toThrow(Invalid)
    const { id } = await send(asUser(`${tag}-w`), { screenPath: 'https://evil.example/ko' })
    expect(await prisma.feedback.findUniqueOrThrow({ where: { id }, select: { screenPath: true, writerJob: true } })).toEqual({ screenPath: null, writerJob: null })
  })
})

describe('의견함 — 최고 관리자만(07-permissions)', () => {
  it('다른 사람에게는 있는지도 알리지 않는다(404)', async () => {
    const { id } = await send(asUser(`${tag}-w`))
    await expect(getFeedbackInbox(admin)).rejects.toThrow(NotFound)
    await expect(getFeedback(admin, id)).rejects.toThrow(NotFound)
    await expect(getFeedbackIssuePreview(admin, id)).rejects.toThrow(NotFound)
    await expect(updateFeedbackStatus(admin, { id, version: 0, status: 'DONE', rejectReason: null })).rejects.toThrow(NotFound)
  })

  it('목록은 직무만, 상세에 이름 · 직무(13-114) · 필터 버튼과 건수', async () => {
    const w = await writer()
    const a = await send(w)
    const b = await send(w, { kind: 'FEATURE' })
    await updateFeedbackStatus(su, { id: b.id, version: 0, status: 'REJECTED', rejectReason: '이번에는 하지 않습니다' })
    const all = await getFeedbackInbox(su)
    expect(all.rows.map((r) => r.no)).toEqual([b.no, a.no])
    expect(all.rows[0]).not.toHaveProperty('writerName')
    expect(all.rows[0]!.writerJob).toBe(`인사 담당 ${tag}`)
    expect(all.counts).toMatchObject({ ALL: 2, RECEIVED: 1, REJECTED: 1, CLOSED: 1, REVIEWING: 0 })
    expect((await getFeedbackInbox(su, { chips: ['CLOSED'] })).rows.map((r) => r.no)).toEqual([b.no])
    expect((await getFeedbackInbox(su, { chips: ['RECEIVED', 'CLOSED'] })).rows).toHaveLength(2)
    expect(await getFeedback(su, a.id)).toMatchObject({ writerName: '한지우', writerJob: `인사 담당 ${tag}`, happened: '계약을 넣었는데 ₩0 입니다.' })
  })
})

describe('상태 바꾸기(13-113)', () => {
  it('반려는 사유 필수 · 이력에 남고 적은 사람에게 사유가 간다 · 다른 상태로 바꾸면 사유를 비운다', async () => {
    const { id, no } = await send(asUser(`${tag}-w`))
    await expect(updateFeedbackStatus(su, { id, version: 0, status: 'REJECTED', rejectReason: ' ' })).rejects.toThrow(Invalid)
    const v1 = await updateFeedbackStatus(su, { id, version: 0, status: 'REJECTED', rejectReason: '재현되지 않습니다' })
    expect(await prisma.feedback.findUniqueOrThrow({ where: { id }, select: { status: true, rejectReason: true } })).toEqual({ status: 'REJECTED', rejectReason: '재현되지 않습니다' })
    const log = await prisma.changeLog.findFirstOrThrow({ where: { entityId: id, type: 'FEEDBACK_STATUS_CHANGED' } })
    expect(log.before).toEqual({ status: 'RECEIVED', rejectReason: null })
    expect(log.after).toEqual({ status: 'REJECTED', rejectReason: '재현되지 않습니다' })
    const mine = (await inboxOf(`${tag}-w`)).map((r) => r.notification)
    expect(mine).toEqual([{ kind: 'FEEDBACK_STATUS', title: `의견 #${no} — 상태: 반려`, body: '보내신 의견: 대시보드 월 환산이 ₩0\n반려 사유: 재현되지 않습니다', href: null }])

    await updateFeedbackStatus(su, { id, version: v1.version, status: 'REVIEWING', rejectReason: '남으면 안 됩니다' })
    expect(await prisma.feedback.findUniqueOrThrow({ where: { id }, select: { status: true, rejectReason: true } })).toEqual({ status: 'REVIEWING', rejectReason: null })
  })

  it('먼저 고친 사람이 있으면 막는다 · 보안은 Git 작업 등록이 될 수 없다 · 자기 의견을 자기가 바꾸면 알림이 없다', async () => {
    const { id } = await send(asUser(`${tag}-w`))
    await updateFeedbackStatus(su, { id, version: 0, status: 'REVIEWING', rejectReason: null })
    await expect(updateFeedbackStatus(su, { id, version: 0, status: 'DONE', rejectReason: null })).rejects.toThrow(Conflict)
    const sec = await send(asUser(`${tag}-w`), { kind: 'SECURITY' })
    await expect(updateFeedbackStatus(su, { id: sec.id, version: 0, status: 'GIT_REGISTERED', rejectReason: null })).rejects.toThrow(Invalid)
    const own = await send(su)
    const before = (await inboxOf(`${tag}-su`)).length
    await updateFeedbackStatus(su, { id: own.id, version: 0, status: 'DONE', rejectReason: null })
    expect((await inboxOf(`${tag}-su`)).filter((r) => r.notification.kind === 'FEEDBACK_STATUS')).toEqual([])
    expect((await inboxOf(`${tag}-su`)).length).toBe(before)
  })
})

describe('Git 작업 — 서버가 거른다(13-111)', () => {
  async function world() {
    const w = await writer()
    await registerAsset(admin, {
      name: '노트북', serial: 'C02XK1ABCD', classId: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
    })
    const assetNo = (await prisma.asset.findFirstOrThrow({ where: { serial: 'C02XK1ABCD' }, select: { assetNo: true } })).assetNo
    const f = await send(w, {
      title: '한지우 노트북이 안 켜집니다',
      happened: `${assetNo}(시리얼 c02xk1abcd)이 안 켜집니다. 연락은 ${tag}-jiwoo@example.com 으로.`,
      expected: '최고관 님께 전달해 주십시오.',
    })
    return { w, f, assetNo }
  }

  it('화면 경로의 ID 자리(13-145, 리뷰 R-60) — 저장 때 :id, 그 전에 저장된 경로도 미리보기에서 :id', async () => {
    const w = await writer()
    const f = await send(w, { screenPath: '/ko/assets/abc123?x=1#y' })
    expect((await prisma.feedback.findUniqueOrThrow({ where: { id: f.id }, select: { screenPath: true } })).screenPath).toBe('/assets/:id')
    expect((await getFeedbackIssuePreview(su, f.id)).body).toContain('## 발생 화면\n/assets/:id\n')
    // 13-145 전에 저장된 의견 — 경로에 ID 가 그대로 있다
    await prisma.feedback.update({ where: { id: f.id }, data: { screenPath: '/contracts/4b1d6c2e-old/edit' } })
    const p = await getFeedbackIssuePreview(su, f.id)
    expect(p.body).toContain('## 발생 화면\n/contracts/:id/edit\n')
    expect(p.body).not.toContain('4b1d6c2e')
  })

  it('미리보기 — 이름 · 자산번호 · 시리얼 · 이메일을 가리고 가린 곳의 수만 준다 · 적은 사람의 이름 · 직무 · 의견 번호는 공개 이슈에 없다(13-138)', async () => {
    const { f, assetNo } = await world()
    const p = await getFeedbackIssuePreview(su, f.id)
    expect(p.title).toBe('[의견] [이름] 노트북이 안 켜집니다')
    expect(p.body).toBe([
      '## 구분\n버그',
      '## 발생 화면\n/dashboard',
      '## 현상\n[자산번호](시리얼 [시리얼])이 안 켜집니다. 연락은 [이메일] 으로.',
      '## 기대 결과\n[이름] 님께 전달해 주십시오.',
      `— K-ITAM 버전 v${APP_VERSION}`,
    ].join('\n\n'))
    expect(JSON.stringify(p)).not.toContain(`인사 담당 ${tag}`)
    expect(JSON.stringify(p)).not.toContain(`#${f.no}`)
    expect(p.hidden).toBe(5)
    expect(p.labels).toEqual(['의견함', 'bug'])
    for (const leak of ['한지우', '최고관', assetNo, 'C02XK1ABCD', 'example.com']) expect(JSON.stringify(p)).not.toContain(leak)
    // 비슷한 묶음(13-131 ③, 리뷰 R-55)이 한 칸 더 — 가짜 GitHub 의 빈 검색이라 빈 목록이다
    expect(Object.keys(p).sort()).toEqual(['body', 'bundles', 'hidden', 'labels', 'title'])
  })

  it('확인 — 저장소 꼴이 틀리면 막는다 · 비면 기본 제보 저장소(13-137) · 고친 글도 다시 거르고 [의견] 을 되붙인다 · labels= 없음(13-140) · 상태가 Git 작업 등록', async () => {
    const { f } = await world()
    process.env.FEEDBACK_REPO = 'not a repo'
    await expect(registerFeedbackIssue(su, { id: f.id, version: 0, title: 'x', body: 'y' })).rejects.toThrow(Invalid)
    delete process.env.FEEDBACK_REPO
    expect((await getFeedbackInbox(su)).repoState).toBe('READY')
    process.env.FEEDBACK_REPO = REPO
    const r = await registerFeedbackIssue(su, { id: f.id, version: 0, title: '노트북 문제 — 한지우', body: '최고관 님이 보셨습니다' })
    const u = new URL(r.url)
    expect(`${u.origin}${u.pathname}`).toBe(`https://github.com/${REPO}/issues/new`)
    expect(u.searchParams.get('title')).toBe('[의견] 노트북 문제 — [이름]')
    expect(u.searchParams.get('body')).toBe('[이름] 님이 보셨습니다')
    expect(u.searchParams.has('labels')).toBe(false)
    expect(r.hidden).toBe(2)
    expect(await prisma.feedback.findUniqueOrThrow({ where: { id: f.id }, select: { status: true, version: true } })).toEqual({ status: 'GIT_REGISTERED', version: 1 })
    expect((await inboxOf(`${tag}-w`)).map((x) => x.notification.title)).toEqual([`의견 #${f.no} — 상태: Git 작업 등록`])
  })

  it('주소가 너무 길면 만들지 않는다 · 보안 의견은 미리보기도 확인도 없다', async () => {
    process.env.FEEDBACK_REPO = REPO
    const { f } = await world()
    await expect(registerFeedbackIssue(su, { id: f.id, version: 0, title: 'x', body: '가'.repeat(1000) })).rejects.toThrow(/줄여 주십시오/)
    expect((await prisma.feedback.findUniqueOrThrow({ where: { id: f.id } })).status).toBe('RECEIVED')
    const sec = await send(asUser(`${tag}-w`), { kind: 'SECURITY' })
    await expect(getFeedbackIssuePreview(su, sec.id)).rejects.toThrow(Invalid)
    await expect(registerFeedbackIssue(su, { id: sec.id, version: 0, title: 'x', body: 'y' })).rejects.toThrow(Invalid)
  })
})

describe('제보 저장소 · 격리 · 묶음(03-decisions 13-129 ~ 13-131 · 리뷰 R-55)', () => {
  const bundleHit = (n: number) => ({
    number: n, title: `묶음 ${n} — 노트북이 켜지지 않음`, html_url: `https://github.com/${REPO}/issues/${n}`, labels: [{ name: '묶음' }],
  })

  it('FEEDBACK_REPO=off — 의견함은 그대로, Git 작업 · 이슈 주소는 꺼 둔 까닭으로 막는다', async () => {
    process.env.FEEDBACK_REPO = 'off'
    const { id } = await send(asUser(`${tag}-w`))
    // 안내 줄의 저장소(13-146, 리뷰 R-61) — 단추가 잠기면 없다
    expect(await getFeedbackInbox(su)).toMatchObject({ repoReady: false, repoState: 'OFF', repo: null })
    await expect(registerFeedbackIssue(su, { id, version: 0, title: 'x', body: 'y' })).rejects.toThrow(/꺼 두었습니다/)
    await expect(updateFeedbackIssue(su, { id, version: 0, issueUrl: `https://github.com/${REPO}/issues/1` })).rejects.toThrow(/꺼 두었습니다/)
    process.env.FEEDBACK_REPO = 'not a repo'
    expect(await getFeedbackInbox(su)).toMatchObject({ repoState: 'INVALID', repo: null })
    // 비면 기본 제보 저장소(13-137)
    delete process.env.FEEDBACK_REPO
    expect(await getFeedbackInbox(su)).toMatchObject({ repoReady: true, repoState: 'READY', repo: 'kgg1226/K-ITAM-feedback' })
    process.env.FEEDBACK_REPO = REPO
    expect((await getFeedbackInbox(su)).repo).toBe(REPO)
    expect(github).toEqual([])
  })

  it('미리보기 — 거른 제목의 낱말로만 열린 묶음을 찾는다(이름 · 이메일은 질의에 없다)', async () => {
    process.env.FEEDBACK_REPO = REPO
    await writer()
    fakeGithub(() => Response.json({ items: [bundleHit(12), bundleHit(40)] }))
    const f = await send(asUser(`${tag}-w`), { title: '한지우 노트북이 켜지지 않습니다' })
    const p = await getFeedbackIssuePreview(su, f.id)
    expect(p.bundles).toEqual([
      { number: 12, title: '묶음 12 — 노트북이 켜지지 않음', url: `https://github.com/${REPO}/issues/12` },
      { number: 40, title: '묶음 40 — 노트북이 켜지지 않음', url: `https://github.com/${REPO}/issues/40` },
    ])
    expect(github).toHaveLength(1)
    const q = new URL(github[0]!.url).searchParams.get('q')!
    expect(q).toBe(`repo:${REPO} is:issue is:open label:"묶음" 노트북이 켜지지 않습니다`)
    expect(q).not.toContain('한지우')
  })

  it('미리보기 — GitHub 가 실패해도 미리보기는 나간다(목록 없이)', async () => {
    process.env.FEEDBACK_REPO = REPO
    fakeGithub(() => { throw new Error('network down') })
    const f = await send(asUser(`${tag}-w`))
    const p = await getFeedbackIssuePreview(su, f.id)
    expect(p.bundles).toEqual([])
    expect(p.title).toBe('[의견] 대시보드 월 환산이 ₩0')
  })

  it('확인 — 고른 묶음은 본문 끝 "묶음: #n" 한 줄, 다시 고르면 바뀌고, 번호가 이상하면 막는다', async () => {
    process.env.FEEDBACK_REPO = REPO
    const f = await send(asUser(`${tag}-w`))
    const r = await registerFeedbackIssue(su, { id: f.id, version: 0, title: 'x', body: '본문입니다\n\n묶음: #3', bundle: 12 })
    expect(new URL(r.url).searchParams.get('body')).toBe('본문입니다\n\n묶음: #12')
    const again = await registerFeedbackIssue(su, { id: f.id, version: 1, title: 'x', body: '본문입니다\n\n묶음: #12', bundle: null })
    expect(new URL(again.url).searchParams.get('body')).toBe('본문입니다')
    await expect(registerFeedbackIssue(su, { id: f.id, version: 2, title: 'x', body: 'y', bundle: 0 })).rejects.toThrow(Invalid)
    await expect(registerFeedbackIssue(su, { id: f.id, version: 2, title: 'x', body: 'y', bundle: 1.5 })).rejects.toThrow(Invalid)
  })

  it('보안 의견 — 비공개 취약점 신고 주소는 저장소가 준비됐을 때만(비면 기본 제보 저장소), 글을 싣지 않는다 · 다른 의견에는 없다', async () => {
    const sec = await send(asUser(`${tag}-w`), { kind: 'SECURITY', title: '권한 없이 남의 계정이 보입니다', happened: '한지우 계정으로 다른 사람 화면이 보입니다' })
    delete process.env.FEEDBACK_REPO
    expect((await getFeedback(su, sec.id)).securityReportUrl).toBe('https://github.com/kgg1226/K-ITAM-feedback/security/advisories/new')
    process.env.FEEDBACK_REPO = 'not a repo'
    expect((await getFeedback(su, sec.id)).securityReportUrl).toBeNull()
    process.env.FEEDBACK_REPO = 'off'
    expect((await getFeedback(su, sec.id)).securityReportUrl).toBeNull()
    process.env.FEEDBACK_REPO = REPO
    const url = (await getFeedback(su, sec.id)).securityReportUrl!
    expect(url).toBe(`https://github.com/${REPO}/security/advisories/new`)
    for (const leak of ['권한', '한지우', '?']) expect(url).not.toContain(leak)
    const bug = await send(asUser(`${tag}-w`))
    expect((await getFeedback(su, bug.id)).securityReportUrl).toBeNull()
    // 상태는 그대로 — 신고를 올렸으면 사람이 바꾼다
    expect((await prisma.feedback.findUniqueOrThrow({ where: { id: sec.id } })).status).toBe('RECEIVED')
  })

  it('묶음 현황 — 이어진 이슈의 부모가 묶음이면 번호 · 단계, 아니면 null · 최고 관리자만', async () => {
    process.env.FEEDBACK_REPO = REPO
    const { id } = await send(asUser(`${tag}-w`))
    expect(await getFeedbackBundle(su, id)).toBeNull()
    expect(github).toEqual([])
    await updateFeedbackIssue(su, { id, version: 0, issueUrl: `https://github.com/${REPO}/issues/171` })
    fakeGithub(() => Response.json({ ...bundleHit(12), state: 'open', labels: [{ name: '묶음' }, { name: '개발 중' }] }))
    expect(await getFeedbackBundle(su, id)).toEqual({
      number: 12, url: `https://github.com/${REPO}/issues/12`, stage: '개발 중', closed: false, fixedIn: null, updateNeeded: false,
    })
    expect(github.map((g) => g.url)).toEqual([`https://api.github.com/repos/${REPO}/issues/171/parent`])
    // 고쳐졌으면(13-131 ⑤ · 리뷰 92) — 이 설치본(APP_VERSION)보다 높은 판이면 업데이트를 권하고, 같거나 낮으면 권하지 않는다
    const fixed = (v: string) => fakeGithub(() => Response.json({ ...bundleHit(12), state: 'closed', labels: [{ name: '묶음' }, { name: `고침 v${v}` }] }))
    fixed('999.0.0')
    expect(await getFeedbackBundle(su, id)).toMatchObject({ stage: '고침 v999.0.0', closed: true, fixedIn: '999.0.0', updateNeeded: true })
    fixed(APP_VERSION)
    expect(await getFeedbackBundle(su, id)).toMatchObject({ fixedIn: APP_VERSION, updateNeeded: false })
    fixed('0.0.1')
    expect(await getFeedbackBundle(su, id)).toMatchObject({ fixedIn: '0.0.1', updateNeeded: false })
    fakeGithub(() => Response.json({ message: 'Not Found' }, { status: 404 }))
    expect(await getFeedbackBundle(su, id)).toBeNull()
    await expect(getFeedbackBundle(admin, id)).rejects.toThrow(NotFound)
  })
})

describe('이슈 주소(03-flows 24)', () => {
  it('그 저장소의 이슈 번호 꼴만 · 이력에 남는다 · 비우면 지운다 · 보안은 없다', async () => {
    process.env.FEEDBACK_REPO = REPO
    const { id } = await send(asUser(`${tag}-w`))
    await expect(updateFeedbackIssue(su, { id, version: 0, issueUrl: 'https://github.com/other/repo/issues/3' })).rejects.toThrow(Invalid)
    const r = await updateFeedbackIssue(su, { id, version: 0, issueUrl: `https://github.com/${REPO}/issues/171#issuecomment-1` })
    expect(r).toEqual({ version: 1, issueUrl: `https://github.com/${REPO}/issues/171` })
    expect((await getFeedbackInbox(su)).rows[0]).toMatchObject({ issueNumber: 171 })
    expect((await prisma.changeLog.findFirstOrThrow({ where: { entityId: id, type: 'FEEDBACK_ISSUE_LINKED' } })).after).toEqual({ issueUrl: `https://github.com/${REPO}/issues/171` })
    expect(await updateFeedbackIssue(su, { id, version: 1, issueUrl: null })).toEqual({ version: 2, issueUrl: null })
    const sec = await send(asUser(`${tag}-w`), { kind: 'SECURITY' })
    await expect(updateFeedbackIssue(su, { id: sec.id, version: 0, issueUrl: `https://github.com/${REPO}/issues/1` })).rejects.toThrow(Invalid)
  })

  it('DB 도 막는다 — 보안 의견의 이슈 주소 · 반려인데 사유 없음(마이그레이션 CHECK)', async () => {
    const sec = await send(asUser(`${tag}-w`), { kind: 'SECURITY' })
    await expect(prisma.feedback.update({ where: { id: sec.id }, data: { issueUrl: 'https://github.com/a/b/issues/1' } })).rejects.toThrow()
    await expect(prisma.feedback.update({ where: { id: sec.id }, data: { status: 'REJECTED' } })).rejects.toThrow()
  })
})

describe('보관 — 닫힌 의견 3년(03-decisions 13-116)', () => {
  it('3년 지난 완료 · 반려만 지우고, 처리 중 · 3년 안 된 닫힌 의견은 남으며, FEEDBACK_PURGE 한 줄에 건수와 기준일', async () => {
    const now = new Date('2026-12-01T03:00:00Z') // 한국 2026-12-01 12:00 — 기준일은 2023-12-01
    const old = new Date('2023-11-30T00:00:00Z')
    const fresh = new Date('2023-12-01T00:00:00Z')
    const mk = async (status: 'RECEIVED' | 'REVIEWING' | 'GIT_REGISTERED' | 'DONE' | 'REJECTED', updatedAt: Date) => {
      const { id } = await send(asUser(`${tag}-w`))
      // 테스트는 층 검사의 예외 — 상태와 바뀐 때를 직접 맞춘다(반려는 사유가 있어야 한다 — CHECK)
      await prisma.$executeRaw`UPDATE feedback SET status = ${status}::"FeedbackStatus", reject_reason = ${status === 'REJECTED' ? '사유' : null}, updated_at = ${updatedAt} WHERE id = ${id}::uuid`
      return id
    }
    const gone = [await mk('DONE', old), await mk('REJECTED', old)]
    const kept = [await mk('RECEIVED', old), await mk('REVIEWING', old), await mk('GIT_REGISTERED', old), await mk('DONE', fresh)]
    expect(await runFeedbackCleanup(now)).toEqual({ deleted: 2, before: '2023-12-01' })
    expect(await prisma.feedback.count({ where: { id: { in: gone } } })).toBe(0)
    expect(await prisma.feedback.count({ where: { id: { in: kept } } })).toBe(4)
    const log = await prisma.changeLog.findFirstOrThrow({ where: { type: 'FEEDBACK_PURGE' } })
    expect(log).toMatchObject({ entity: 'feedback', entityId: '2023-12-01', action: 'DELETE', actorId: null, source: 'system' })
    expect(log.before).toEqual({ count: 2, before: '2023-12-01' })
    // 같은 날 다시 돌면 지울 것이 없고 줄도 남기지 않는다
    expect(await runFeedbackCleanup(now)).toEqual({ deleted: 0, before: '2023-12-01' })
    expect(await prisma.changeLog.count({ where: { type: 'FEEDBACK_PURGE' } })).toBe(1)
  })
})
