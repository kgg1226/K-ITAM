// 의견 보내기 · 의견함(03-flows 24, 03-decisions 13-71 · 13-75 · 13-111 ~ 13-115, 리뷰 R-46).
// service 함수 하나가 트랜잭션 하나다 — 상태 변경과 change_log 를 같은 경계에 두고, 알림은 커밋 뒤에 보낸다(절대 규칙 6).
// **원장의 거름 목록 · 원문 · 이슈 주소를 로그에 남기지 않는다**(절대 규칙 9).
import { prisma } from '@/core/infra/db'
import { APP_VERSION } from '@/core/infra/app-version'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canManageFeedback, canSendFeedback } from '@/core/domain/auth/policy'
import { Conflict, Forbidden, Invalid, NotFound } from '@/core/domain/errors'
import { redactMatcher, redactWith } from '@/core/domain/redact'
import { countText } from '@/core/domain/money-view'
import { writeChangeLog, writeSystemChangeLog } from '@/core/app/record/change-log'
import { kstDayStart, kstToday, shiftDayYears } from '@/core/domain/day'
import { actorPersonIds, listAccountNames } from '@/core/app/account/names'
import { loadRedactWords } from '@/core/app/redact/words'
import { notify } from '@/core/app/notify'
import { listPersonJobLabels, sameNameSubs } from '@/modules/directory/reads'
import type {
  FeedbackBundleDto, FeedbackCountsDto, FeedbackDetailDto, FeedbackInboxDto, FeedbackPreviewDto, FeedbackRegisterDto, FeedbackRowDto,
  FeedbackSubmitDto,
} from './dto'
import {
  CLOSED_STATUSES, FEEDBACK_STATUSES, ISSUE_TITLE_HEAD, compareVersions, fixedVersionOf, ISSUE_URL_MAX, LIMITS, bundleSearchWords, canGoPublic, cleanScreenPath, isBundleNumber,
  guideRepo, issueBody, issueLabels, issueNewUrl, issueNumberOf, issueTitle, parseIssueUrl, repoStateOf, securityReportUrl, withBundleLine,
  type FeedbackChip, type FeedbackKind, type FeedbackStatus,
} from './rules'
import { bundleOfIssue, searchOpenBundles } from './github'
import { ko } from './locales/ko'

/** 의견함 목록 한 번에 — 최신이 위(screens "의견함") */
export const INBOX_TAKE = 200

function requireSend(ctx: Ctx) {
  if (!canSendFeedback(ctx)) throw new Forbidden()
}

/** 의견함은 최고 관리자만 — 다른 사람에게는 있는지도 알리지 않는다(404, 07-permissions) */
function requireManage(ctx: Ctx) {
  if (!canManageFeedback(ctx)) throw new NotFound()
}

/** `FEEDBACK_REPO` 의 상태(13-129) — 비밀이 아니지만 로그에 적지 않는다(쓸 일이 없다) */
const repoState = () => repoStateOf(process.env.FEEDBACK_REPO)

/** 제보 저장소 — 준비됐을 때만(`owner/name` 꼴). 꺼 둠 · 비었음 · 꼴이 틀림은 null */
function repoOf(): string | null {
  return repoState().repo
}

/** Git 작업 · 이슈 주소를 막는 까닭 — 꺼 둠이면 그 말, 아니면 설정이 없다는 말 */
const noRepoMessage = () => (repoState().state === 'OFF' ? ko.gitOff : ko.gitNoRepo)

function within(label: string, v: string, max: number, required: boolean): string | null {
  const t = v.trim()
  if (!t) {
    if (required) throw new Invalid(`${label} 칸을 채워 주십시오.`)
    return null
  }
  if (t.length > max) throw new Invalid(`${label} 칸은 ${countText(max)}자까지 적으십시오.`)
  return t
}

const labelOf = (no: number) => `의견 #${no}`

/**
 * 의견 보내기 — 로그인한 누구나(03-flows 24 "보내기"). 한 줄 + `FEEDBACK_SUBMITTED` 를 한 트랜잭션에, 커밋 뒤 알림.
 * 적은 때의 직무 이름을 남긴다(본인의 직무는 늘 보인다 — directory reads). 변경 이력에는 종류 · 상태만 — **글은 싣지 않는다**
 * (변경 이력은 의견함보다 넓게 읽힌다).
 */
export async function createFeedback(
  ctx: Ctx,
  input: { kind: FeedbackKind; title: string; happened: string; expected: string | null; screenPath: string | null },
): Promise<FeedbackSubmitDto> {
  requireSend(ctx)
  const title = within(ko.fieldTitle, input.title, LIMITS.title, true)!
  const happened = within(ko.happened, input.happened, LIMITS.body, true)!
  const expected = within(ko.expected, input.expected ?? '', LIMITS.body, false)
  const screenPath = cleanScreenPath(input.screenPath)
  const writerJob = ctx.personId
    ? (await listPersonJobLabels(ctx, [ctx.personId])).get(ctx.personId)?.jobRoleName ?? null
    : null

  const row = await prisma.$transaction(async (tx) => {
    const made = await tx.feedback.create({
      data: { kind: input.kind, title, happened, expected, screenPath, writerUserId: ctx.userId, writerJob },
      select: { id: true, no: true },
    })
    await writeChangeLog(tx, ctx, {
      entity: 'feedback', entityId: made.id, type: 'FEEDBACK_SUBMITTED', label: labelOf(made.no), action: 'CREATE',
      after: { kind: input.kind, status: 'RECEIVED' },
    })
    return made
  })

  // 커밋 뒤 — 알림이 실패해도 의견은 남는다. 본문은 종류 · 번호만(03-decisions 13-112). 조사는 번호가 아니라 고정된 말 "의견" 에
  // 붙인다(13-171 ④ · 리뷰 R-82 나)
  const security = input.kind === 'SECURITY'
  await notify({
    kind: security ? 'FEEDBACK_SECURITY' : 'FEEDBACK_NEW',
    title: `${security ? '보안 의견' : '새 의견'} #${row.no} — ${ko.kind[input.kind]}`,
    body: security
      ? `보안 의견(#${row.no})이 들어왔습니다. 공개 이슈로 등록하지 않습니다 — 의견함에서 확인하십시오.`
      : `의견(#${row.no} · ${ko.kind[input.kind]})이 들어왔습니다. 의견함에서 확인하십시오.`,
    href: `/feedback?id=${row.id}`,
    targetId: row.id,
  })
  return { id: row.id, no: row.no }
}

function toRow(r: {
  id: string; no: number; kind: FeedbackKind; title: string; writerJob: string | null; status: FeedbackStatus
  issueUrl: string | null; createdAt: Date
}): FeedbackRowDto {
  return {
    id: r.id, no: r.no, kind: r.kind, title: r.title, writerJob: r.writerJob, status: r.status,
    issueUrl: r.issueUrl, issueNumber: issueNumberOf(r.issueUrl), createdAt: r.createdAt.toISOString(),
  }
}

const ROW_SELECT = {
  id: true, no: true, kind: true, title: true, writerJob: true, status: true, issueUrl: true, createdAt: true,
} as const

/**
 * 의견함 — 필터 버튼(접수 · 검토 중 · Git 작업 등록 · 닫힘)으로 거른 목록과 건수. 여럿 고르면 하나라도 맞는 것(OR), 닫힘 = 완료 + 반려.
 * 최고 관리자만
 */
export async function getFeedbackInbox(ctx: Ctx, filter: { chips?: readonly FeedbackChip[] } = {}): Promise<FeedbackInboxDto> {
  requireManage(ctx)
  const wanted = [...new Set((filter.chips ?? []).flatMap((c) => (c === 'CLOSED' ? [...CLOSED_STATUSES] : [c])))]
  const where = wanted.length > 0 ? { status: { in: wanted } } : {}
  const [rows, groups] = await Promise.all([
    prisma.feedback.findMany({ where, select: ROW_SELECT, orderBy: [{ createdAt: 'desc' }, { no: 'desc' }], take: INBOX_TAKE }),
    prisma.feedback.groupBy({ by: ['status'], _count: { _all: true } }),
  ])
  const counts = Object.fromEntries([...FEEDBACK_STATUSES, 'ALL', 'CLOSED'].map((k) => [k, 0])) as FeedbackCountsDto
  for (const g of groups) {
    counts[g.status] = g._count._all
    counts.ALL += g._count._all
    if (CLOSED_STATUSES.includes(g.status)) counts.CLOSED += g._count._all
  }
  const repo = repoState()
  return { rows: rows.map(toRow), counts, repoReady: repo.state === 'READY', repoState: repo.state, repo: guideRepo(repo.state, repo.repo) }
}

/** 의견 하나 — 적은 사람의 이름은 이 값에만 있다(13-114). 최고 관리자만 */
export async function getFeedback(ctx: Ctx, id: string): Promise<FeedbackDetailDto> {
  requireManage(ctx)
  const r = await prisma.feedback.findUnique({
    where: { id },
    select: { ...ROW_SELECT, happened: true, expected: true, screenPath: true, rejectReason: true, writerUserId: true, version: true },
  })
  if (!r) throw new NotFound(id)
  const [names, persons] = await Promise.all([listAccountNames([r.writerUserId]), actorPersonIds([r.writerUserId])])
  // 적은 사람 — 계정에 이어진 임직원이 같은 이름일 때만 "조직 · 직책"(리뷰 R-57). 이름이 없거나 이어진 사람이 없으면 없다
  const writerPerson = names.has(r.writerUserId) ? persons.get(r.writerUserId) : undefined
  const subs = await sameNameSubs(ctx, [writerPerson])
  const repo = repoOf()
  return {
    ...toRow(r), happened: r.happened, expected: r.expected, screenPath: r.screenPath, rejectReason: r.rejectReason,
    writerName: names.get(r.writerUserId) ?? null, version: r.version,
    ...(writerPerson && subs.has(writerPerson) ? { writerSub: subs.get(writerPerson)! } : {}),
    securityReportUrl: r.kind === 'SECURITY' && repo ? securityReportUrl(repo) : null,
  }
}

type Before = { id: string; no: number; kind: FeedbackKind; title: string; status: FeedbackStatus; rejectReason: string | null; issueUrl: string | null; writerUserId: string }

async function loadForChange(id: string): Promise<Before> {
  const r = await prisma.feedback.findUnique({
    where: { id },
    select: { id: true, no: true, kind: true, title: true, status: true, rejectReason: true, issueUrl: true, writerUserId: true },
  })
  if (!r) throw new NotFound(id)
  return r
}

/**
 * 적은 사람에게 — 상태가 바뀌었다(13-113). 끌 수 없고 갈 곳이 없다. **바꾼 사람이 적은 사람이면 보내지 않는다.**
 * 본문은 의견 제목 + 반려면 사유 + 이슈 번호.
 */
async function tellWriter(ctx: Ctx, b: Before, after: { status: FeedbackStatus; rejectReason: string | null; issueUrl: string | null }) {
  if (b.writerUserId === ctx.userId) return
  const issue = issueNumberOf(after.issueUrl)
  await notify({
    kind: 'FEEDBACK_STATUS',
    title: `의견 #${b.no} — 상태: ${ko.status[after.status]}`,
    body: [
      `보내신 의견: ${b.title}`,
      ...(after.status === 'REJECTED' && after.rejectReason ? [`반려 사유: ${after.rejectReason}`] : []),
      ...(issue ? [`GitHub 이슈 #${issue}`] : []),
    ].join('\n'),
    href: null,
    targetId: b.id,
    toUserIds: [b.writerUserId],
  })
}

/**
 * 상태 바꾸기(03-flows 24 "상태"). 어느 상태에서 어느 상태로든 바꿀 수 있다. 반려는 사유 필수 · 다른 상태는 사유를 비운다.
 * 보안 의견은 Git 작업 등록이 될 수 없다(13-75). 바꾸기 · `FEEDBACK_STATUS_CHANGED` 는 한 트랜잭션, 알림은 커밋 뒤.
 */
export async function updateFeedbackStatus(
  ctx: Ctx,
  input: { id: string; version: number; status: FeedbackStatus; rejectReason: string | null },
): Promise<{ version: number }> {
  requireManage(ctx)
  const reason = input.status === 'REJECTED' ? within(ko.rejectReason, input.rejectReason ?? '', LIMITS.rejectReason, true) : null
  const b = await loadForChange(input.id)
  if (input.status === 'GIT_REGISTERED' && !canGoPublic(b.kind)) throw new Invalid('보안 의견은 Git 작업으로 등록하지 않습니다.')
  if (b.status === input.status && b.rejectReason === reason) throw new Invalid('변경된 것이 없습니다.')
  const version = await prisma.$transaction(async (tx) => {
    const { count } = await tx.feedback.updateMany({
      where: { id: b.id, version: input.version },
      data: { status: input.status, rejectReason: reason, version: { increment: 1 } },
    })
    if (count === 0) throw new Conflict(ko.stale)
    await writeChangeLog(tx, ctx, {
      entity: 'feedback', entityId: b.id, type: 'FEEDBACK_STATUS_CHANGED', label: labelOf(b.no), action: 'UPDATE',
      before: { status: b.status, rejectReason: b.rejectReason }, after: { status: input.status, rejectReason: reason },
    })
    return input.version + 1
  })
  await tellWriter(ctx, b, { status: input.status, rejectReason: reason, issueUrl: b.issueUrl })
  return { version }
}

/**
 * 거른 제목 · 본문(13-111) — 원장 목록은 이 함수 밖으로 나가지 않는다. 표지는 13-138 — 제목 `[의견] `, 본문 `## 종류` 와 끝 줄
 * "— K-ITAM 판 vX.Y.Z". 의견 번호와 적은 사람의 직무는 공개 이슈에 싣지 않는다(의견함에는 그대로).
 */
async function redactedIssue(b: { kind: Exclude<FeedbackKind, 'SECURITY'>; title: string; happened: string; expected: string | null; screenPath: string | null }) {
  const m = redactMatcher(await loadRedactWords())
  const title = redactWith(b.title, m)
  const happened = redactWith(b.happened, m)
  const expected = b.expected ? redactWith(b.expected, m) : null
  // 저장된 경로도 한 번 더 다듬는다 — 13-145 전에 저장된 의견은 ID 자리가 그대로다. 이미 다듬은 경로는 그대로 나온다
  const path = cleanScreenPath(b.screenPath)
  const screen = path ? redactWith(path, m) : null
  return {
    title: issueTitle(title.text),
    body: issueBody({ kind: b.kind, screenPath: screen?.text ?? null, happened: happened.text, expected: expected?.text ?? null, version: APP_VERSION }),
    hidden: title.count + happened.count + (expected?.count ?? 0) + (screen?.count ?? 0),
  }
}

function requirePublic(kind: FeedbackKind): asserts kind is Exclude<FeedbackKind, 'SECURITY'> {
  if (!canGoPublic(kind)) throw new Invalid('보안 의견은 공개 이슈로 등록하지 않습니다.')
}

/**
 * Git 작업 미리보기(03-flows 24) — **서버가 거른** 제목 · 본문 · 라벨 · 가린 곳의 수. 적은 사람의 이름은 받는 자리가 없다(13-114).
 * 저장하지 않는다.
 */
export async function getFeedbackIssuePreview(ctx: Ctx, id: string): Promise<FeedbackPreviewDto> {
  requireManage(ctx)
  const r = await prisma.feedback.findUnique({
    where: { id }, select: { kind: true, title: true, happened: true, expected: true, screenPath: true },
  })
  if (!r) throw new NotFound(id)
  requirePublic(r.kind)
  const issue = await redactedIssue({ ...r, kind: r.kind })
  // 비슷한 묶음(13-131 ③) — 서버가 거른 제목의 낱말로만 찾는다. 실패하면 빈 목록이고 미리보기는 그대로 나간다
  const repo = repoOf()
  const bundles = repo ? await searchOpenBundles(repo, bundleSearchWords(issue.title)) : []
  return { title: issue.title, body: issue.body, labels: issueLabels(r.kind), hidden: issue.hidden, bundles }
}

/**
 * 이어진 이슈의 묶음 현황(13-131 ② · 리뷰 R-55) — 붙여 넣은 이슈가 묶음의 하위 이슈면 그 묶음의 번호 · 단계. 상세를 열 때 화면이 부른다.
 * 저장소가 준비되지 않았거나 이슈 주소가 없거나 GitHub 조회가 실패하면 null — 의견함을 막지 않는다.
 */
export async function getFeedbackBundle(ctx: Ctx, id: string): Promise<FeedbackBundleDto> {
  requireManage(ctx)
  const r = await prisma.feedback.findUnique({ where: { id }, select: { kind: true, issueUrl: true } })
  if (!r) throw new NotFound(id)
  const repo = repoOf()
  if (!repo || !canGoPublic(r.kind) || !r.issueUrl) return null
  const parsed = parseIssueUrl(r.issueUrl, repo)
  if (!parsed) return null
  const b = await bundleOfIssue(repo, parsed.number)
  if (!b) return null
  // 고쳐졌으면(13-131 ⑤) 그 판 — 이 설치본이 그보다 낮거나 판을 견줄 수 없으면 업데이트를 권한다
  const fixedIn = fixedVersionOf(b.stage)
  const cmp = fixedIn ? compareVersions(APP_VERSION, fixedIn) : 0
  return { ...b, fixedIn, updateNeeded: fixedIn !== null && (cmp === null || cmp < 0) }
}

/**
 * 확인 — 미리보기에서 고친 제목 · 본문을 **서버가 한 번 더 거른 뒤** 새 이슈 화면 주소를 만든다(13-111). 제목 앞의 `[의견]` 이
 * 빠졌으면 다시 붙인다(13-138). `labels=` 는 싣지 않는다(13-140). 같은 트랜잭션에서 상태가 Git 작업 등록이 된다.
 * 주소는 저장하지 않고 로그에도 남기지 않는다 — 돌려줄 뿐이다.
 */
export async function registerFeedbackIssue(
  ctx: Ctx,
  input: { id: string; version: number; title: string; body: string; bundle?: number | null },
): Promise<FeedbackRegisterDto> {
  requireManage(ctx)
  const repo = repoOf()
  if (!repo) throw new Invalid(noRepoMessage())
  const bundle = input.bundle ?? null
  if (bundle !== null && !isBundleNumber(bundle)) throw new Invalid('묶음 번호가 올바르지 않습니다.')
  const b = await loadForChange(input.id)
  requirePublic(b.kind)
  const rawTitle = within(ko.previewTitle, input.title, 300, true)!
  const rawBody = within(ko.previewBody, input.body, 20_000, true)!
  const m = redactMatcher(await loadRedactWords())
  // 제목 머리 `[의견]`(13-138)이 빠졌으면 다시 붙인다 — 제보 저장소의 작업이 이 머리와 본문 끝 표지로 `의견함` 을 붙인다(13-140 · 13-154)
  const t = redactWith(rawTitle.startsWith(ISSUE_TITLE_HEAD) ? rawTitle : issueTitle(rawTitle), m)
  const body = redactWith(rawBody, m)
  // 묶음에 더하기(13-131 ③) — 본문 끝에 `묶음: #n` 한 줄. 잇기는 제보 저장소의 작업이 한다(격리되지 않았고 열린 묶음일 때만)
  const url = issueNewUrl(repo, { title: t.text, body: withBundleLine(body.text, bundle) })
  if (url.length > ISSUE_URL_MAX) {
    throw new Invalid(`본문이 길어 GitHub 주소에 다 싣지 못합니다 — 지금 ${countText(url.length)}자, ${countText(ISSUE_URL_MAX)}자까지입니다. 줄여 주십시오.`)
  }
  const changed = b.status !== 'GIT_REGISTERED'
  const version = await prisma.$transaction(async (tx) => {
    const { count } = await tx.feedback.updateMany({
      where: { id: b.id, version: input.version },
      data: { status: 'GIT_REGISTERED', rejectReason: null, version: { increment: 1 } },
    })
    if (count === 0) throw new Conflict(ko.stale)
    if (changed) {
      await writeChangeLog(tx, ctx, {
        entity: 'feedback', entityId: b.id, type: 'FEEDBACK_STATUS_CHANGED', label: labelOf(b.no), action: 'UPDATE',
        before: { status: b.status, rejectReason: b.rejectReason }, after: { status: 'GIT_REGISTERED', rejectReason: null },
      })
    }
    return input.version + 1
  })
  if (changed) await tellWriter(ctx, b, { status: 'GIT_REGISTERED', rejectReason: null, issueUrl: b.issueUrl })
  return { url, hidden: t.count + body.count, version }
}

/**
 * 이슈 주소 붙이기(03-flows 24 "이슈 주소") — 그 저장소의 이슈 번호 꼴만, 비우면 지운다. 보안 의견에는 없다.
 * `FEEDBACK_ISSUE_LINKED` 를 같은 트랜잭션에.
 */
export async function updateFeedbackIssue(
  ctx: Ctx,
  input: { id: string; version: number; issueUrl: string | null },
): Promise<{ version: number; issueUrl: string | null }> {
  requireManage(ctx)
  const b = await loadForChange(input.id)
  requirePublic(b.kind)
  let url: string | null = null
  if (input.issueUrl?.trim()) {
    const repo = repoOf()
    if (!repo) throw new Invalid(noRepoMessage())
    const parsed = parseIssueUrl(input.issueUrl, repo)
    if (!parsed) throw new Invalid(`이슈 주소는 https://github.com/${repo}/issues/<번호> 형식으로 붙여 넣으십시오.`)
    url = parsed.url
  }
  if (url === b.issueUrl) throw new Invalid('변경된 것이 없습니다.')
  const version = await prisma.$transaction(async (tx) => {
    const { count } = await tx.feedback.updateMany({
      where: { id: b.id, version: input.version },
      data: { issueUrl: url, version: { increment: 1 } },
    })
    if (count === 0) throw new Conflict(ko.stale)
    await writeChangeLog(tx, ctx, {
      entity: 'feedback', entityId: b.id, type: 'FEEDBACK_ISSUE_LINKED', label: labelOf(b.no), action: 'UPDATE',
      before: { issueUrl: b.issueUrl }, after: { issueUrl: url },
    })
    return input.version + 1
  })
  return { version, issueUrl: url }
}

/** 닫힌 의견의 보관 기간(03-decisions 13-116 — 할당·해제 요청 · 변경 이력과 같은 3년) */
const FEEDBACK_RETAIN_YEARS = 3

/**
 * 보관 기간 정리 — 닫힌 의견(완료 · 반려)을 마지막으로 바뀐 날로부터 3년 뒤 지운다(05-operations "보관 기간 정리 작업", 13-116).
 * 처리 중(접수 · 검토 중 · Git 작업 등록)은 지우지 않는다. 오늘(한국 날짜)에서 3년 전 같은 날의 00:00 보다 이르게 바뀐 줄을 한 번에 지우고,
 * 지운 사실을 `change_log` 에 한 줄 — 건수와 기준일만(제목 · 글은 남기지 않는다). 지운 것이 없으면 남기지 않는다.
 */
export async function runFeedbackCleanup(now = new Date()): Promise<{ deleted: number; before: string }> {
  const before = shiftDayYears(kstToday(now), -FEEDBACK_RETAIN_YEARS)
  const deleted = await prisma.$transaction(async (tx) => {
    const r = await tx.feedback.deleteMany({ where: { status: { in: [...CLOSED_STATUSES] }, updatedAt: { lt: kstDayStart(before) } } })
    if (r.count === 0) return 0
    await writeSystemChangeLog(tx, {
      entity: 'feedback', entityId: before, type: 'FEEDBACK_PURGE',
      label: `닫힌 의견 ${r.count}건 삭제 — ${before} 이전(보관 ${FEEDBACK_RETAIN_YEARS}년)`,
      action: 'DELETE', before: { count: r.count, before },
    })
    return r.count
  })
  return { deleted, before }
}
