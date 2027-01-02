// 접근 통제 — IP 제한 설정, 로그인 이력, 자동 차단 해제. 층 2.
//
// 표(ip_setting · ip_allowlist · block · login_log · device_cookie)는 core 에 있다. proxy 와 로그인
// 훅이 읽기 때문이다(02-data-model "접근 통제 표는 core 에 둔다"). 이 모듈은 설정을 바꾸고 보여 준다.
// 집행(차단·검사·기록)은 core/app/access 가 한다.

import type { UnknownColumn } from '@/core/domain/csv/header'
import { createHash } from 'node:crypto'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import { decodeCsv } from '@/core/domain/csv/decode'
import { CsvError, parseCsv } from '@/core/domain/csv/parse'
import { sheetErrorsOf } from '@/core/domain/csv/sheet-error'
import { toCsv } from '@/core/domain/csv/write'
import { ipKey, isPrivateIp } from '@/core/domain/ip/addr'
import { geoSourcePath, lookupGeo } from '@/core/infra/ip-geo'
import { accessLocationMode } from '@/core/app/settings/access-location'
import { findPeopleForAccess, listPersonNames, listWorkLocationBriefs } from '@/modules/directory/reads'
import { findAssetsForAccess, listAssetBriefs } from '@/modules/lifecycle/reads'
import { actorNameLabeler, findAccountsByLogin, listAccountLabels, listAccountParts, normalLogin } from '@/core/app/account/names'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canAddIpAllow, canManageIpGuard, canReadIpGuard, canReleaseBlock, canSeeAccessLocation, canSeeLoginLog } from '@/core/domain/auth/policy'
import { countIpRestricted } from '@/core/app/access/perms'
import { Conflict, Forbidden, Invalid, NotFound, requireConfirm } from '@/core/domain/errors'
import { exactIpv4, isAllowed, normalizeCidr, MIN_PREFIX } from '@/core/domain/ip/cidr'
import { kstDayRange, kstDayStart, kstStamp, kstToday, shiftDayYears, shiftDays } from '@/core/domain/day'
import { maskLogin } from '@/core/domain/mask'
import { purgeLogBefore, writeChangeLog, writeSystemChangeLog } from '@/core/app/record/change-log'
import { logReviewMonthIn } from '@/core/app/record/periodic-check'
import { invalidateBlocks, invalidateGuard, loadGuard } from '@/core/app/access/guard'
import type {
  LoginFilterCountsDto, LoginFilterDto, LoginLogExportDto, LoginLogRowDto, LoginTagDto, LoginWeekCountsDto,
  BlockDto, IpAllowDto, IpGuardDto, IpGuardState, LogReviewDto,
  AccessImportApplyDto, AccessImportPreviewDto, AccessListDto, RemoteAccessSourceDto,
} from './dto'
import { ko } from './locales/ko'
import {
  ACCESS_IMPORT_MAX_BYTES, ACCESS_IMPORT_MAX_ROWS, accessMemoError, isAbroad, judgeAccess, monthNumber, parseAccessAt, readAccessHeader,
  reviewMemoError, reviewMonthOf, type AccessColumn, type LogReviewResult,
} from './rules'

/** 확인을 기다리는 시간. 지나면 `loadGuard()` 가 끈다(03-flows 2). */
export const GRACE_MS = 15 * 60_000

/** 권한이 없으면 404 — 조회를 숨기는 화면에서 403 을 주면 기능 존재가 드러난다(07-permissions). */
function requireRead(ctx: Ctx) {
  if (!canReadIpGuard(ctx)) throw new NotFound()
}

/** 허용 IP 추가 — 접속 보안 수정. 추가로는 아무도 잠기지 않는다(03-decisions 8-1). */
function requireAdd(ctx: Ctx) {
  requireRead(ctx)
  if (!canAddIpAllow(ctx)) throw new Forbidden()
}

/** 켜기 · 끄기 · 확인 · 허용 IP 지우기 — 최고 관리자 전용(03-decisions 8-1). 목록을 줄이면 잠길 수 있다. */
function requireManage(ctx: Ctx) {
  requireRead(ctx)
  if (!canManageIpGuard(ctx)) throw new Forbidden()
}

function requireLog(ctx: Ctx) {
  if (!canSeeLoginLog(ctx)) throw new NotFound()
}

function requireRelease(ctx: Ctx) {
  if (!canReleaseBlock(ctx)) throw new NotFound()
}

/** 수행자 표시. `user` 는 core 소유라 창구로 읽는다(R-12). */
const userNames = (ids: (string | null)[]) => listAccountLabels(ids)

function stateOf(s: { enabled: boolean; pendingUntil: Date | null; confirmedAt: Date | null } | null, now: Date): IpGuardState {
  if (!s?.enabled) return 'OFF'
  if (!s.confirmedAt && s.pendingUntil && s.pendingUntil > now) return 'PENDING'
  return 'ON'
}

/** 설정 행은 하나(id 1)다. 처음 고칠 때 만든다. */
async function settingOf(tx: Prisma.TransactionClient) {
  return tx.ipSetting.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} })
}

/**
 * 바뀐 뒤의 목록에 **현재 IP 가 있어야** 저장한다(03-flows 2 "저장 전 검증"). 현재 IP 를 모르면
 * 검증이 성립하지 않으므로 거부한다 — nginx 가 없어 `X-Real-IP` 가 비는 환경이 그렇다.
 */
function assertKeepsMe(currentIp: string | null, cidrs: string[]) {
  if (!currentIp) {
    throw new Invalid('현재 접속 IP 를 알 수 없어 IP 제한을 켤 수 없습니다. nginx 가 X-Real-IP 를 넘기는지 확인하십시오.')
  }
  if (!isAllowed(currentIp, cidrs)) {
    throw new Invalid(`지금 접속한 IP(${currentIp})가 허용 목록에 없습니다. 이대로 저장하면 이 화면에 다시 들어올 수 없습니다 — 현재 IP 를 먼저 추가하십시오.`)
  }
}

// ── IP 제한 설정 ─────────────────────────────────────────

export async function getIpGuard(ctx: Ctx, currentIp: string | null): Promise<IpGuardDto> {
  requireRead(ctx)
  const now = new Date()
  // 유예가 지났으면 여기서도 원복이 돈다 — 화면이 "유예 중" 으로 남아 있지 않게.
  await loadGuard(now)
  const [setting, list, restricted] = await Promise.all([
    prisma.ipSetting.findUnique({ where: { id: 1 } }),
    prisma.ipAllowlist.findMany({ orderBy: { createdAt: 'asc' } }),
    countIpRestricted(prisma),
  ])
  const names = await userNames(list.map((x) => x.createdBy))
  const state = stateOf(setting, now)
  const suggested = currentIp ? normalizeCidr(currentIp) : null
  return {
    state,
    pendingUntil: state === 'PENDING' ? kstStamp(setting!.pendingUntil!) : null,
    confirmedAt: setting?.confirmedAt ? kstStamp(setting.confirmedAt) : null,
    version: setting?.version ?? 0,
    currentIp,
    currentIpAllowed: currentIp ? isAllowed(currentIp, list.map((x) => x.cidr)) : false,
    suggestedCidr: suggested,
    restricted,
    entries: list.map<IpAllowDto>((x) => ({
      id: x.id,
      cidr: x.cidr,
      note: x.note,
      createdBy: names.get(x.createdBy) ?? null,
      createdAt: kstStamp(x.createdAt),
    })),
  }
}

/**
 * 켜고 끈다. **켤 때마다 15분 유예를 새로 건다** — 확인을 누르지 않으면 저절로 꺼진다.
 * 끄는 쪽은 유예 없이 바로 끈다. 끄는 쪽으로는 잠길 수 없다(03-flows 2).
 */
export async function updateIpGuard(
  ctx: Ctx,
  input: { enabled: boolean; version: number },
  currentIp: string | null,
): Promise<void> {
  requireManage(ctx)
  await prisma.$transaction(async (tx) => {
    const before = await settingOf(tx)
    if (input.enabled) {
      const list = await tx.ipAllowlist.findMany({ select: { cidr: true } })
      assertKeepsMe(currentIp, list.map((x) => x.cidr))
    }
    const r = await tx.ipSetting.updateMany({
      where: { id: 1, version: input.version },
      data: input.enabled
        ? { enabled: true, confirmedAt: null, pendingUntil: new Date(Date.now() + GRACE_MS), version: { increment: 1 } }
        : { enabled: false, confirmedAt: null, pendingUntil: null, version: { increment: 1 } },
    })
    if (r.count === 0) throw new Conflict('그 사이 다른 곳에서 설정이 변경되었습니다. 화면을 새로고침한 뒤 다시 하십시오.')
    const after = await tx.ipSetting.findUniqueOrThrow({ where: { id: 1 } })
    await writeChangeLog(tx, ctx, {
      entity: 'ip_setting', entityId: '1',
      type: 'IP_GUARD_UPDATE', label: input.enabled ? 'IP 제한 켬 — 15분 안에 확인' : 'IP 제한 끔',
      action: 'UPDATE', before, after,
    })
  })
  invalidateGuard()
}

/**
 * 유예 중인 설정을 확인한다. **누를 수 있다는 것 자체가 접속이 살아 있다는 증거다** — 켜진 뒤로는
 * 목록 밖의 시스템 운영자가 이 화면에 오지 못한다(03-flows 2).
 */
export async function confirmIpGuard(
  ctx: Ctx,
  input: { version: number },
  currentIp: string | null,
): Promise<void> {
  requireManage(ctx)
  await prisma.$transaction(async (tx) => {
    const before = await settingOf(tx)
    const now = new Date()
    if (stateOf(before, now) !== 'PENDING') throw new Conflict('확인을 기다리는 설정이 없습니다. 화면을 새로고침하십시오.')
    const list = await tx.ipAllowlist.findMany({ select: { cidr: true } })
    assertKeepsMe(currentIp, list.map((x) => x.cidr))
    const r = await tx.ipSetting.updateMany({
      where: { id: 1, version: input.version, enabled: true, confirmedAt: null, pendingUntil: { gt: now } },
      data: { confirmedAt: now, pendingUntil: null, version: { increment: 1 } },
    })
    if (r.count === 0) throw new Conflict('그 사이 설정이 변경되었거나 유예가 끝났습니다. 화면을 새로고침하십시오.')
    const after = await tx.ipSetting.findUniqueOrThrow({ where: { id: 1 } })
    await writeChangeLog(tx, ctx, {
      entity: 'ip_setting', entityId: '1',
      type: 'IP_GUARD_CONFIRM', label: `IP 제한 확인 — ${currentIp}`,
      action: 'UPDATE', before, after,
    })
  })
  invalidateGuard()
}

/**
 * 켜진 상태에서 목록을 고치면 **유예가 다시 걸린다.** 한 번 확인했다고 영구히 풀리면, 목록에서
 * 자기 IP 를 빼도 자동 원복이 작동하지 않는다(02-data-model ip_setting).
 */
async function rearmIfOn(tx: Prisma.TransactionClient) {
  const s = await settingOf(tx)
  if (!s.enabled) return
  await tx.ipSetting.update({
    where: { id: 1 },
    data: { confirmedAt: null, pendingUntil: new Date(Date.now() + GRACE_MS), version: { increment: 1 } },
  })
}

export async function createIpAllow(
  ctx: Ctx,
  input: { cidr: string; note?: string | null },
  currentIp: string | null,
): Promise<{ id: string }> {
  requireAdd(ctx)
  const cidr = normalizeCidr(input.cidr)
  if (!cidr) {
    throw new Invalid(`IPv4 주소나 대역으로 입력하십시오. 예: 203.0.113.7 또는 203.0.113.0/24 — /${MIN_PREFIX} 보다 넓은 대역은 받지 않습니다.`)
  }
  const note = input.note?.trim() || null
  const id = await prisma.$transaction(async (tx) => {
    const exists = await tx.ipAllowlist.findFirst({ where: { cidr } })
    if (exists) throw new Conflict(`같은 대역(${cidr})이 이미 목록에 있습니다.`)
    const after = await tx.ipAllowlist.create({ data: { cidr, note, createdBy: ctx.userId } })
    // 추가는 유예를 다시 걸지 않는다 — 목록을 넓힐 뿐이라 아무도 잠그지 못한다. 이미 걸린 유예는 그대로 둔다.
    // 누가 추가하든 같다 — 넘겨받은 사람의 추가가 IP 제한을 끄는 길이 되지 않게(03-flows 2, 05-questions U3-11).
    await writeChangeLog(tx, ctx, {
      entity: 'ip_allowlist', entityId: after.id,
      type: 'IP_ALLOW_ADD', label: note ? `${cidr} (${note})` : cidr,
      action: 'CREATE', after,
    })
    return after.id
  })
  invalidateGuard()
  return { id }
}

export async function deleteIpAllow(ctx: Ctx, id: string, currentIp: string | null, opts: { confirmed?: boolean } = {}): Promise<void> {
  requireManage(ctx)
  await prisma.$transaction(async (tx) => {
    const before = await tx.ipAllowlist.findUnique({ where: { id } })
    if (!before) throw new NotFound()
    const setting = await settingOf(tx)
    if (setting.enabled) {
      const rest = await tx.ipAllowlist.findMany({ where: { id: { not: id } }, select: { cidr: true } })
      assertKeepsMe(currentIp, rest.map((x) => x.cidr))
    }
    // IP 제한이 켜져 있으면 그 주소의 대상이 접속할 수 없게 된다 — 확인(confirm-0101, 리뷰 R-389)
    requireConfirm(opts.confirmed ?? false, [setting.enabled && ko.allowDeleteBlocks])
    await tx.ipAllowlist.delete({ where: { id } })
    await rearmIfOn(tx)
    await writeChangeLog(tx, ctx, {
      entity: 'ip_allowlist', entityId: id,
      type: 'IP_ALLOW_REMOVE', label: before.note ? `${before.cidr} (${before.note})` : before.cidr,
      action: 'DELETE', before,
    })
  })
  invalidateGuard()
}

// ── 로그인 이력 ────────────────────────────────────────────

/** 한 화면에 올리는 최근 기록 수. 1년치를 한 번에 내리지 않는다. */
export const LOG_LIMIT = 200

/** 결과 버튼 · 요약 카드의 값(13-41 · 13-42) — 순서가 화면의 순서다 */
export const LOGIN_FILTERS: readonly LoginFilterDto[] = ['SUCCESS', 'FAIL', 'IP_NOT_ALLOWED', 'ACCOUNT_LOCKED']

/** 버튼 하나의 조건 — 비밀번호 틀림은 실패 전부("없는 아이디" 도 든다), 거부는 까닭으로 가른다 */
function filterWhere(f: LoginFilterDto): Prisma.LoginLogWhereInput {
  if (f === 'SUCCESS' || f === 'FAIL') return { result: f }
  return { result: 'BLOCKED', failReason: f }
}

/** 여럿 고르면 OR(한 줄이 결과 하나 — screens "필터 버튼" 로그인 이력 줄). 아무것도 고르지 않으면 전부 */
function filtersWhere(fs: readonly LoginFilterDto[]): Prisma.LoginLogWhereInput {
  return fs.length === 0 ? {} : { OR: fs.map(filterWhere) }
}

/** 로그인 이력의 IP 필터(03-decisions 13-163) — 한 주소. 비면 걸지 않는다 */
export type LoginIpScope = { ip?: string | null }

/**
 * IP 필터의 조건 — 그 주소와 **정확히 같은** 줄만(대역 · 앞부분 맞춤 없음). 화면이 `?ip=` 를 먼저 검사하지만 이 창구도 다시 본다 —
 * IPv4 한 주소가 아니면 걸지 않는다(화면과 같은 규칙: 잘못된 값은 오류가 아니라 무시, 리뷰 R-69).
 */
function ipWhere(scope: LoginIpScope): Prisma.LoginLogWhereInput {
  const ip = scope.ip ? exactIpv4(scope.ip) : null
  return ip ? { ip } : {}
}

/** 회사 계정 로그인 거절 사유 — 이력의 `failReason` 이 그대로 꼬리표다(03-flows 32) */
const COMPANY_TAGS = ['COMPANY_EMAIL_UNVERIFIED', 'COMPANY_SUPERADMIN', 'COMPANY_NOT_LISTED', 'COMPANY_ON_LEAVE', 'COMPANY_LEFT', 'COMPANY_LOGIN_REQUIRED'] as const

/** 결과 꼬리표(06-glossary "로그인 이력의 결과 꼬리표") — 실패는 입력한 아이디가 지금 있는 계정이면 비밀번호 틀림, 아니면 없는 아이디 */
function tagOf(result: string, failReason: string | null, registered: boolean): LoginTagDto {
  if (result === 'SUCCESS') return 'SUCCESS'
  if (result === 'ENDED') {
    if (failReason === 'SIGNED_IN_ELSEWHERE' || failReason === 'DEVICE_REVOKED') return failReason
    return 'ENDED_LOCKED'
  }
  if (result === 'FAIL' && failReason === 'DEVICE_NOT_REGISTERED') return 'DEVICE_NOT_REGISTERED'
  if (result === 'FAIL') return registered ? 'WRONG_PASSWORD' : 'UNKNOWN_ID'
  if (failReason === 'IP_NOT_ALLOWED' || failReason === 'ACCOUNT_LOCKED') return failReason
  if (failReason && (COMPANY_TAGS as readonly string[]).includes(failReason)) return failReason as LoginTagDto
  return 'BLOCKED'
}

/**
 * 로그인 이력 화면의 표 — 최근 `LOG_LIMIT` 건(screens "로그인 이력", 03-decisions 13-42).
 *
 * - 계정 칸: 로그인한(거부된) 줄은 그 계정의 이름 · 이메일. 실패 줄은 입력한 아이디가 **지금 있는 로그인 계정**과 같으면(대소문자 무시)
 *   그 계정의 이름 · 이메일, 아니면 **가린 값만**(`maskLogin` — 내보내기와 같은 함수). 입력한 아이디 원문은 dto 에 싣지 않는다(절대 규칙 9 의
 *   예외는 DB 안뿐 — 화면으로도 나가지 않는다). 대조는 그릴 때 한 번 하고 저장하지 않는다.
 * - 계정이 있는지는 이 화면(로그인 이력 조회)에서만 드러난다 — 로그인 화면은 없는 아이디와 틀린 비밀번호를 같은 말로 막는다(03-flows 1).
 */
export async function listLoginLogs(
  ctx: Ctx,
  filter: { results?: readonly LoginFilterDto[] } & LoginIpScope = {},
): Promise<LoginLogRowDto[]> {
  requireLog(ctx)
  const rows = await prisma.loginLog.findMany({
    // 결과 버튼(OR)과 IP 필터는 함께 걸린다(AND) — 200건 제한 · 정렬은 거른 뒤의 줄에 그대로(리뷰 R-69)
    where: { AND: [filtersWhere(filter.results ?? []), ipWhere(filter)] },
    orderBy: { at: 'desc' },
    take: LOG_LIMIT,
    select: {
      id: true, at: true, userId: true, attemptedId: true, ip: true, result: true,
      failReason: true, newDevice: true, device: { select: { label: true } },
    },
  })
  const [byId, byLogin] = await Promise.all([
    listAccountParts(rows.map((r) => r.userId)),
    findAccountsByLogin(rows.filter((r) => !r.userId).map((r) => r.attemptedId)),
  ])
  return rows.map((r) => {
    const found = r.userId
      ? byId.get(r.userId) ?? null
      : r.attemptedId ? byLogin.get(normalLogin(r.attemptedId)) ?? null : null
    return {
      id: r.id,
      at: kstStamp(r.at),
      account: found,
      // 로그인한 줄은 계정이 지워졌어도 입력값이 없다 — 가릴 것이 없으면 null(화면은 "—")
      // 아무것도 넣지 않은 시도는 가린 값도 빈 글자다 — 화면이 "—" 로 보이게 null
      maskedId: found ? null : maskLogin(r.attemptedId) || null,
      ip: r.ip,
      tag: tagOf(r.result, r.failReason, found !== null),
      device: r.device?.label ?? null,
      newDevice: r.newDevice,
    }
  })
}

/**
 * 요약 카드 넷(13-41) — **최근 7일**(오늘 포함, 한국 날짜) 안의 로그인 시도 수. 표의 200건 제한과 따로 센다.
 * `from` · `to` 는 같은 7일 — 화면의 "내보내기" 단추가 내보내기 화면의 기간 칸에 담는다(13-39).
 * IP 필터가 걸려 있으면 그 IP 의 시도만 센다(리뷰 R-69 — 요약 띠도 같은 `ip` 를 건다).
 */
export async function countLoginWeek(ctx: Ctx, scope: LoginIpScope = {}, now = new Date()): Promise<LoginWeekCountsDto> {
  requireLog(ctx)
  const to = kstToday(now)
  const from = shiftDays(to, -6)
  const at = kstDayRange(from, to)!
  const counts = await countByFilter({ at, ...ipWhere(scope) })
  return { ...counts, from, to }
}

/**
 * 결과 버튼의 건수 — 남아 있는 기록 전부(1년, screens "필터 버튼" 로그인 이력 줄). 버튼 하나만 골랐을 때의 수와 "전체".
 * IP 필터가 걸려 있으면 그 IP 안에서 센다(다른 줄 조건은 걸린 채 — `StatusFilter` 의 건수 규칙). `total` 은 IP 와 상관없이
 * 남은 기록 전부 — 걸러 0건일 때 "조건에 맞는 기록이 없습니다" 와 "아직 …" 을 가른다(리뷰 R-66 다).
 */
export async function countLoginFilters(ctx: Ctx, scope: LoginIpScope = {}): Promise<LoginFilterCountsDto> {
  requireLog(ctx)
  const where = ipWhere(scope)
  const scoped = Object.keys(where).length > 0
  const [counts, all, total] = await Promise.all([
    countByFilter(where),
    prisma.loginLog.count({ where }),
    scoped ? prisma.loginLog.count() : null,
  ])
  return { ...counts, all, total: total ?? all }
}

/** 결과 · 까닭으로 한 번에 센다 — 버튼 넷의 조건(`filterWhere`)과 같은 가르기 */
async function countByFilter(where: Prisma.LoginLogWhereInput): Promise<Record<LoginFilterDto, number>> {
  const groups = await prisma.loginLog.groupBy({ by: ['result', 'failReason'], where, _count: { _all: true } })
  const out: Record<LoginFilterDto, number> = { SUCCESS: 0, FAIL: 0, IP_NOT_ALLOWED: 0, ACCOUNT_LOCKED: 0 }
  for (const g of groups) {
    if (g.result === 'SUCCESS' || g.result === 'FAIL') out[g.result] += g._count._all
    else if (g.failReason === 'IP_NOT_ALLOWED' || g.failReason === 'ACCOUNT_LOCKED') out[g.failReason] += g._count._all
  }
  return out
}

/**
 * 즉시 내보내기(evidence)의 로그인 이력 — 기간(한국 날짜) 안의 줄을 최근 순으로 `limit` 줄까지(03-flows 15, 03-decisions 13-30).
 * 권한은 화면과 같은 `login_log` 조회. **입력한 아이디 원문은 돌려주지 않는다** — 가린 값(`maskedId`)만 준다. 원문이 이 모듈 밖으로
 * 나가는 길을 두지 않는다(절대 규칙 9 의 예외는 DB 안뿐 — 파일로 빠지면 1년 삭제 밖에 남는다). 등록된 계정은 id 만 주고,
 * 이름 · 이메일 · 가림은 부르는 쪽이 core 의 계정 창구로 붙인다. 결과 · 실패 까닭은 화면과 같은 말이다.
 */
export async function listLoginLogsForExport(
  ctx: Ctx, f: { from: string; to: string; limit: number },
): Promise<LoginLogExportDto[]> {
  requireLog(ctx)
  // 기간은 두 끝이 다 있어야 한다 — 틀린 기간으로 전부를 돌려주지 않는다(리뷰 63. 부르는 쪽이 먼저 막아도 창구가 다시 막는다)
  const at = kstDayRange(f.from, f.to)
  if (!at?.gte || !at.lte) throw new Invalid(ko.logExportPeriod)
  const rows = await prisma.loginLog.findMany({
    where: { at },
    orderBy: { at: 'desc' },
    take: f.limit,
    select: {
      at: true, userId: true, attemptedId: true, ip: true, result: true,
      failReason: true, newDevice: true, device: { select: { label: true } },
    },
  })
  return rows.map((r) => ({
    at: kstStamp(r.at),
    result: ko.logResult[r.result] ?? r.result,
    failReason: r.failReason ? ko.logReason[r.failReason] ?? r.failReason : null,
    userId: r.userId,
    maskedId: maskLogin(r.attemptedId),
    ip: r.ip,
    device: r.device?.label ?? null,
    newDevice: r.newDevice,
  }))
}

// ── 자동 차단 ────────────────────────────────────────────

/** 차단 목록 — 접속 보안 조회(07-permissions, 05-questions X-8 (ㄱ)). 로그인 이력 권한과 따로 준다. */
export async function listBlocks(ctx: Ctx): Promise<{ active: BlockDto[]; released: BlockDto[] }> {
  requireRead(ctx)
  const [active, released] = await Promise.all([
    prisma.block.findMany({ where: { releasedAt: null }, orderBy: { blockedAt: 'desc' } }),
    prisma.block.findMany({ where: { releasedAt: { not: null } }, orderBy: { releasedAt: 'desc' }, take: 50 }),
  ])
  const all = [...active, ...released]
  const names = await userNames(all.flatMap((b) => [b.userId, b.releasedBy]))
  const dto = (b: (typeof all)[number]): BlockDto => ({
    id: b.id,
    ip: b.ip,
    reason: b.reason,
    target: b.userId ? names.get(b.userId) ?? null : null,
    blockedAt: kstStamp(b.blockedAt),
    permanent: b.permanent,
    releasedBy: b.releasedBy ? names.get(b.releasedBy) ?? null : null,
    releasedAt: b.releasedAt ? kstStamp(b.releasedAt) : null,
    version: b.version,
  })
  return { active: active.map(dto), released: released.map(dto) }
}

/** 해제한다. 영구 차단도 풀 수 있다 — 잘못 올린 것을 되돌릴 길은 남긴다(03-flows 3). */
export async function releaseBlock(ctx: Ctx, id: string, input: { version: number }): Promise<void> {
  requireRelease(ctx)
  await prisma.$transaction(async (tx) => {
    const before = await tx.block.findUnique({ where: { id } })
    if (!before) throw new NotFound()
    if (before.releasedAt) throw new Conflict('이미 해제된 차단입니다.')
    const r = await tx.block.updateMany({
      where: { id, version: input.version, releasedAt: null },
      data: { releasedAt: new Date(), releasedBy: ctx.userId, version: { increment: 1 } },
    })
    if (r.count === 0) throw new Conflict('그 사이 차단이 변경되었습니다. 화면을 새로고침하십시오.')
    const after = await tx.block.findUniqueOrThrow({ where: { id } })
    await writeChangeLog(tx, ctx, {
      entity: 'block', entityId: id,
      type: 'BLOCK_RELEASE', label: before.permanent ? `${before.ip} (영구)` : before.ip,
      action: 'UPDATE', before, after,
    })
  })
  invalidateBlocks()
}

/** 영구 차단으로 올린다 — "검토했고 계속 막는다". 해제할 수 있는 것은 같다. */
export async function escalateBlock(ctx: Ctx, id: string, input: { version: number }): Promise<void> {
  requireRelease(ctx)
  await prisma.$transaction(async (tx) => {
    const before = await tx.block.findUnique({ where: { id } })
    if (!before) throw new NotFound()
    if (before.releasedAt) throw new Conflict('해제된 차단은 영구 차단으로 변경할 수 없습니다.')
    if (before.permanent) throw new Conflict('이미 영구 차단입니다.')
    const r = await tx.block.updateMany({
      where: { id, version: input.version, releasedAt: null },
      data: { permanent: true, version: { increment: 1 } },
    })
    if (r.count === 0) throw new Conflict('그 사이 차단이 변경되었습니다. 화면을 새로고침하십시오.')
    const after = await tx.block.findUniqueOrThrow({ where: { id } })
    await writeChangeLog(tx, ctx, {
      entity: 'block', entityId: id,
      type: 'BLOCK_PERMANENT', label: before.ip,
      action: 'UPDATE', before, after,
    })
  })
  invalidateBlocks()
}

// ── 보관 기간 정리 (매일 02:00) ─────────────────────────

/** `login_log` 의 보관 기간. 절대 규칙 9 — `attemptedId` 는 침해 조사용 예외이며 1년 뒤 삭제된다. */
const LOGIN_LOG_RETAIN_YEARS = 1

/**
 * 보관 기간 정리 — `login_log` 1년(05-operations "보관 기간 정리 작업"). 오늘(한국 날짜)에서 1년 전
 * 같은 날의 00:00 보다 이른 로그인 이력을 한 번에 지우고, 지운 사실을 `change_log` 에 한 줄 남긴다.
 * 기록에는 시도한 아이디가 들어 있다 — 지운 기록이 없으면 파기했다는 것을 보일 수 없다.
 * 그날 다시 돌면 기준이 같아 지울 것이 없고, 지운 것이 없으면 남기지 않는다.
 */
export async function runLoginLogCleanup(now = new Date()): Promise<{ deleted: number; before: string }> {
  const before = shiftDayYears(kstToday(now), -LOGIN_LOG_RETAIN_YEARS)
  const deleted = await prisma.$transaction(async (tx) => {
    // 앱 역할은 기록 표를 지울 수 없다 — 소유 역할의 정리 함수로만(13-268, 리뷰 R-218)
    const r = { count: await purgeLogBefore(tx, 'login_log', kstDayStart(before)) }
    if (r.count === 0) return 0
    await writeSystemChangeLog(tx, {
      entity: 'login_log', entityId: before, type: 'LOGIN_LOG_PURGE',
      label: `로그인 이력 ${r.count}건 삭제 — ${before} 이전(보관 ${LOGIN_LOG_RETAIN_YEARS}년)`,
      action: 'DELETE', before: { count: r.count, before },
    })
    return r.count
  })
  return { deleted, before }
}

/** 신뢰된 기기 · 해제된 자동 차단의 보관 기간(03-decisions 13-275 ② ③, 리뷰 R-225) — 로그인 이력과 같은 1년 */
const DEVICE_RETAIN_YEARS = 1
const BLOCK_RETAIN_YEARS = 1

/**
 * 보관 기간 정리 — 마지막 사용이 1년 + 하루 지난 신뢰된 기기(`device_cookie`). 기준을 로그인 이력 정리보다 하루 늦게 잡는다.
 * 로그인마다 `lastSeenAt` 을 미므로 그 기기를 가리키는 로그인 이력은 모두 `lastSeenAt` 이전이고, 그만큼 먼저 지워져 있다.
 * 그래도 아직 가리키는 이력이 있으면 그 기기는 건너뛴다 — 앱 역할은 `login_log` 를 고칠 수 없어(13-268) `ON DELETE SET NULL` 이
 * 거절되기 때문이다. 다음 날 다시 본다.
 */
export async function runDeviceCookieCleanup(now = new Date()): Promise<{ deleted: number; before: string }> {
  const before = shiftDays(shiftDayYears(kstToday(now), -DEVICE_RETAIN_YEARS), -1)
  const deleted = await prisma.$transaction(async (tx) => {
    const r = await tx.deviceCookie.deleteMany({ where: { lastSeenAt: { lt: kstDayStart(before) }, logins: { none: {} } } })
    if (r.count === 0) return 0
    await writeSystemChangeLog(tx, {
      entity: 'device_cookie', entityId: before, type: 'DEVICE_COOKIE_PURGE',
      label: `신뢰된 기기 ${r.count}건 삭제 — 마지막 사용 ${before} 이전(보관 ${DEVICE_RETAIN_YEARS}년)`,
      action: 'DELETE', before: { count: r.count, before },
    })
    return r.count
  })
  return { deleted, before }
}

/**
 * 보관 기간 정리 — 해제된 뒤 1년 지난 자동 차단(`block`). 해제되지 않은 차단 · 영구 차단은 지금 효력이 있어 남긴다.
 * 해제 · 영구 전환은 `change_log`(`BLOCK_RELEASE` · `BLOCK_PERMANENT`, 3년)에 따로 남아 있다.
 */
export async function runBlockCleanup(now = new Date()): Promise<{ deleted: number; before: string }> {
  const before = shiftDayYears(kstToday(now), -BLOCK_RETAIN_YEARS)
  const deleted = await prisma.$transaction(async (tx) => {
    const r = await tx.block.deleteMany({ where: { releasedAt: { not: null, lt: kstDayStart(before) } } })
    if (r.count === 0) return 0
    await writeSystemChangeLog(tx, {
      entity: 'block', entityId: before, type: 'BLOCK_PURGE',
      label: `해제된 자동 차단 ${r.count}건 삭제 — 해제 ${before} 이전(보관 ${BLOCK_RETAIN_YEARS}년)`,
      action: 'DELETE', before: { count: r.count, before },
    })
    return r.count
  })
  return { deleted, before }
}

// ── 로그 점검 기록(03-flows 25, 03-decisions 13-241, 리뷰 R-177 — ISMS-P 2.9.5) ──────────────
// 권한은 로그인 이력 조회(없으면 없는 것과 같다 — 404). 대상은 지난달분 하나뿐이고, 저장한 기록은 고치거나 지우지 않는다.

/**
 * 로그인 이력 상단 한 줄이 읽는다 — 지난달분 기록과 점검자 이름. 설치한 뒤 첫 점검 대상 달 전이면 null(줄이 없다 — 03-flows 25 "설치한 날",
 * 리뷰 R-346). 대상 달의 판정은 정기 점검의 로그 점검 줄과 같은 core 의 함수다(`logReviewMonthIn`)
 */
export async function getLogReview(ctx: Ctx, now: Date = new Date()): Promise<LogReviewDto | null> {
  requireLog(ctx)
  const month = await logReviewMonthIn(kstToday(now))
  if (!month) return null
  const row = await prisma.logReview.findUnique({ where: { month } })
  if (!row) return { month, review: null }
  const name = await actorNameLabeler([row.reviewedBy])
  return { month, review: { result: row.result, reviewedAt: kstToday(row.reviewedAt), reviewer: name(row.reviewedBy) } }
}

/**
 * 점검 기록 남기기 — 대상 달은 서버가 정한다(지난달분). 같은 달 두 번째 저장은 거절한다(`month` 유일).
 * 첫 점검 대상 달 전(설치 전 달)이면 같은 트랜잭션에서 판정해 거절한다 — 화면에 줄이 없는 달이다(리뷰 R-346).
 * 저장과 같은 트랜잭션에 `LOG_REVIEW` 한 줄(after = 대상 달 · 결과 · 메모).
 */
export async function createLogReview(
  ctx: Ctx, input: { result: LogReviewResult; memo: string }, now: Date = new Date(),
): Promise<void> {
  requireLog(ctx)
  const bad = reviewMemoError(input.result, input.memo)
  if (bad === 'required') throw new Invalid(ko.reviewMemoRequired)
  if (bad === 'tooLong') throw new Invalid(ko.reviewMemoTooLong)
  const month = reviewMonthOf(now)
  const memo = input.memo.trim() || null
  try {
    await prisma.$transaction(async (tx) => {
      if (await logReviewMonthIn(kstToday(now), tx) !== month) throw new Conflict(ko.reviewDone)
      const row = await tx.logReview.create({ data: { month, result: input.result, memo, reviewedBy: ctx.userId, reviewedAt: now } })
      await writeChangeLog(tx, ctx, {
        entity: 'log_review', entityId: row.id, type: 'LOG_REVIEW',
        label: ko.reviewMonth(monthNumber(month)), action: 'CREATE',
        after: { month, result: input.result, memo },
      })
    })
  } catch (e) {
    if (typeof e === 'object' && e !== null && (e as { code?: string }).code === 'P2002') throw new Conflict(ko.reviewDone)
    throw e
  }
}

// ── 접속 위치 기록(03-flows 30, 03-decisions 13-257, 리뷰 R-195) ──────────────
// 표 `access_location` 은 이 모듈의 것(로그인 이력과 같은 권한 · 같은 1년 보관). 사람 · 근무지는 directory, 자산은 lifecycle 의 창구로
// 읽는다(층 2 → 0 · 1). 켜고 끄는 설정은 core(`app_setting`)에 있다. **IP · 이메일 · 이름을 애플리케이션 로그에 남기지 않는다**(절대 규칙 9).

/** 조회 · 확인 · 가져오기 — 로그인 이력 조회 권한. 없으면 없는 것과 같다(404) */
function requireAccess(ctx: Ctx) {
  if (!canSeeAccessLocation(ctx)) throw new NotFound()
}

/** 가져오기 · 확인은 켜져 있을 때만(03-flows 30 "끄기" — 가져오기 · 판정이 멈춘다) */
async function requireOn(): Promise<{ cityCheck: boolean }> {
  const mode = await accessLocationMode()
  if (!mode.on) throw new Invalid(ko.access.off)
  return { cityCheck: mode.cityCheck }
}

const regionNames = new Intl.DisplayNames(['ko'], { type: 'region' })

/** "일본 · 도쿄" — 나라 이름은 한국어, 도시는 DB 의 표기 그대로 */
function regionText(country: string | null, city: string | null): string | null {
  if (!country) return null
  let name = country
  try { name = regionNames.of(country) ?? country } catch { /* 모르는 코드는 그대로 */ }
  return city ? `${name}${ko.access.regionSep}${city}` : name
}

/** `sheet` — 가져오는 열의 수식 오류 값 문구(13-455 · 리뷰 R-423). 있으면 다른 판정보다 먼저 오류다 */
type AccessFileRow = { rowNo: number; at: string; email: string; ip: string; device: string; sheet: string | null }

function readAccessCsv(bytes: Uint8Array): { rows: AccessFileRow[]; unknown: UnknownColumn[] } {
  if (bytes.byteLength > ACCESS_IMPORT_MAX_BYTES) throw new Invalid(ko.access.importTooBig)
  let table: string[][]
  try {
    // UTF-8 · CP949 해석은 가져오기 다섯 종류가 같은 함수다(리뷰 R-415)
    table = parseCsv(decodeCsv(bytes))
  } catch (e) {
    if (e instanceof CsvError) throw new Invalid(e.message)
    throw e
  }
  if (table.length < 2) throw new Invalid(ko.access.importEmpty)
  if (table.length - 1 > ACCESS_IMPORT_MAX_ROWS) throw new Invalid(ko.access.importTooBig)
  const head = readAccessHeader(table[0]!, table.slice(1))
  if (head.missing.length > 0) {
    const names = { at: '시각', email: '계정', ip: '출발지 IP', device: '기기' }
    throw new Invalid(ko.access.importMissing(head.missing.map((c) => names[c]).join(' · ')))
  }
  const cell = (r: string[], c: AccessColumn) => (head.at[c] === undefined ? '' : (r[head.at[c]!] ?? '').trim())
  // 수식 오류 값의 문구는 파일의 열 이름으로 적는다
  const named = Object.fromEntries(Object.values(head.at).map((i) => [table[0]![i]!.trim(), i]))
  const rows = table.slice(1)
    .map((r, i) => ({
      rowNo: i + 2, at: cell(r, 'at'), email: cell(r, 'email'), ip: cell(r, 'ip'), device: cell(r, 'device'),
      sheet: sheetErrorsOf(r, named)[0] ?? null,
    }))
    .filter((r) => r.at || r.email || r.ip || r.device)
  return { rows, unknown: head.unknown }
}

type JudgedAccess =
  | { rowNo: number; kind: 'ERROR' | 'UNREGISTERED'; reason: string }
  | {
    rowNo: number; kind: 'ROW'; at: Date; personId: string; assetId: string | null; ip: string
    country: string | null; city: string | null; workLocationId: string | null; status: 'OK' | 'UNCONFIRMED' | 'UNKNOWN'; abroad: boolean
  }

/**
 * 줄마다 판정한다(03-flows 30 "가져오기" · "판정"). 같은 (사람, 일시, IP) 줄은 파일 안에서도 · 이미 받은 기록과도 한 번만 — 겹친 줄은 건수에
 * 넣지 않고 조용히 뺀다. 판정은 **지금 근무지**로 하고 그 근무지를 줄에 복사한다.
 */
async function judgeAccessFile(ctx: Ctx, rows: AccessFileRow[], cityCheck: boolean, now: Date): Promise<JudgedAccess[]> {
  const people = await findPeopleForAccess(ctx, rows.map((r) => r.email))
  const assets = await findAssetsForAccess(ctx, rows.map((r) => r.device))
  const places = await listWorkLocationBriefs(ctx)
  const keys = rows.map((r) => ipKey(r.ip))
  const geo = await lookupGeo(keys.flatMap((k) => (k && !isPrivateIp(k) ? [k.text] : [])))
  const seen = new Set<string>()
  const draft: JudgedAccess[] = []
  for (const [i, r] of rows.entries()) {
    if (r.sheet) { draft.push({ rowNo: r.rowNo, kind: 'ERROR', reason: r.sheet }); continue }
    const at = parseAccessAt(r.at)
    const k = keys[i]
    if (!at) { draft.push({ rowNo: r.rowNo, kind: 'ERROR', reason: ko.access.why.at }); continue }
    if (at.getTime() > now.getTime()) { draft.push({ rowNo: r.rowNo, kind: 'ERROR', reason: ko.access.why.future }); continue }
    if (!k) { draft.push({ rowNo: r.rowNo, kind: 'ERROR', reason: ko.access.why.ip }); continue }
    if (!r.email) { draft.push({ rowNo: r.rowNo, kind: 'ERROR', reason: ko.access.why.email }); continue }
    const who = people.get(r.email.toLowerCase())
    if (!who) { draft.push({ rowNo: r.rowNo, kind: 'UNREGISTERED', reason: ko.access.why.unregistered }); continue }
    const dup = `${who.id}|${at.toISOString()}|${k.text}`
    if (seen.has(dup)) continue
    seen.add(dup)
    const g = isPrivateIp(k) ? null : (geo.get(k.text) ?? null)
    const place = who.workLocationId ? (places.get(who.workLocationId) ?? null) : null
    draft.push({
      rowNo: r.rowNo, kind: 'ROW', at, personId: who.id, assetId: r.device ? (assets.get(r.device) ?? null) : null, ip: k.text,
      country: g?.country ?? null, city: g?.city ?? null, workLocationId: place ? who.workLocationId : null,
      status: judgeAccess(place, g, cityCheck), abroad: isAbroad(place, g),
    })
  }
  // 이미 받은 줄 — (사람, 일시, IP) 가 같은 것을 뺀다
  const fresh = draft.filter((d): d is Extract<JudgedAccess, { kind: 'ROW' }> => d.kind === 'ROW')
  const have = new Set<string>()
  for (let i = 0; i < fresh.length; i += 1000) {
    const part = fresh.slice(i, i + 1000)
    const found = await prisma.accessLocation.findMany({
      where: { OR: part.map((d) => ({ personId: d.personId, at: d.at, ip: d.ip })) },
      select: { personId: true, at: true, ip: true },
    })
    for (const f of found) have.add(`${f.personId}|${f.at.toISOString()}|${f.ip}`)
  }
  return draft.filter((d) => d.kind !== 'ROW' || !have.has(`${d.personId}|${d.at.toISOString()}|${d.ip}`))
}

function accessPreviewOf(rows: readonly JudgedAccess[], geo: boolean, unknown: UnknownColumn[]): AccessImportPreviewDto {
  const counts = { domestic: 0, abroad: 0, unregistered: 0, error: 0 }
  for (const r of rows) {
    if (r.kind === 'ERROR') counts.error++
    else if (r.kind === 'UNREGISTERED') counts.unregistered++
    else if (r.kind === 'ROW' && r.abroad) counts.abroad++
    else counts.domestic++
  }
  return {
    counts,
    problems: rows.flatMap((r) => (r.kind === 'ROW' ? [] : [{ rowNo: r.rowNo, reason: r.reason }])),
    geo,
    unknown,
    fingerprint: createHash('sha256').update(JSON.stringify(rows, (_k, v) => (typeof v === 'bigint' ? String(v) : v))).digest('hex'),
  }
}

/** 미리보기 — 저장하지 않는다. 파일 원문도 남기지 않는다(임직원 가져오기 13-240 과 같다) */
export async function getAccessImportPreview(ctx: Ctx, bytes: Uint8Array, now = new Date()): Promise<AccessImportPreviewDto> {
  requireAccess(ctx)
  const { cityCheck } = await requireOn()
  const file = readAccessCsv(bytes)
  return accessPreviewOf(await judgeAccessFile(ctx, file.rows, cityCheck, now), geoSourcePath() !== null, file.unknown)
}

/**
 * 적용 — 같은 파일을 다시 판정해 지문이 미리보기와 다르면 아무것도 넣지 않고 새 미리보기를 돌려준다. 미등록 · 오류 줄은 넣지 않는다.
 * 줄 넣기와 `ACCESS_LOCATION_IMPORT` 한 줄(건수만 — 이메일 · IP 는 싣지 않는다)이 한 트랜잭션.
 */
export async function applyAccessImport(
  ctx: Ctx, input: { bytes: Uint8Array; fingerprint: string; source: RemoteAccessSourceDto }, now = new Date(),
): Promise<AccessImportApplyDto> {
  requireAccess(ctx)
  const { cityCheck } = await requireOn()
  const file = readAccessCsv(input.bytes)
  const rows = await judgeAccessFile(ctx, file.rows, cityCheck, now)
  const preview = accessPreviewOf(rows, geoSourcePath() !== null, file.unknown)
  if (preview.fingerprint !== input.fingerprint) return { applied: false, preview }
  const take = rows.filter((r): r is Extract<JudgedAccess, { kind: 'ROW' }> => r.kind === 'ROW')
  const batchId = crypto.randomUUID()
  const unconfirmed = take.filter((r) => r.status === 'UNCONFIRMED').length
  const added = await prisma.$transaction(async (tx) => {
    const r = await tx.accessLocation.createMany({
      data: take.map((d) => ({
        at: d.at, personId: d.personId, assetId: d.assetId, ip: d.ip, country: d.country, city: d.city,
        workLocationId: d.workLocationId, status: d.status, abroad: d.abroad, importBatchId: batchId, source: input.source,
      })),
      skipDuplicates: true,
    })
    await writeChangeLog(tx, ctx, {
      entity: 'access_location', entityId: batchId, type: 'ACCESS_LOCATION_IMPORT', label: ko.access.importTitle, action: 'CREATE',
      after: { added: r.count, ...preview.counts, unconfirmed, source: input.source },
    })
    return r.count
  }, { timeout: 120_000, maxWait: 10_000 })
  return { applied: true, added, unconfirmed }
}

export type AccessFilter = 'unconfirmed' | 'abroad'
export const ACCESS_FILTERS: readonly AccessFilter[] = ['unconfirmed', 'abroad']
export type AccessListQuery = { personId?: string; assetId?: string; filters?: readonly AccessFilter[]; take?: number }

/** 필터 하나의 조건. "해외" 는 가져올 때 적은 `abroad`(근무지 나라와 다름, 근무지가 없으면 KR 밖) — 가져오기 건수 줄과 같은 기준 */
function accessFilterWhere(f: AccessFilter): Prisma.AccessLocationWhereInput {
  if (f === 'unconfirmed') return { status: 'UNCONFIRMED' }
  return { abroad: true }
}

function accessWhere(q: AccessListQuery, filters: readonly AccessFilter[]): Prisma.AccessLocationWhereInput {
  return {
    ...(q.personId ? { personId: q.personId } : {}),
    ...(q.assetId ? { assetId: q.assetId } : {}),
    ...(filters.length > 0 ? { OR: filters.map(accessFilterWhere) } : {}),
  }
}

/** 필터 버튼의 건수 — 그 버튼 하나만 골랐을 때(사람 · 자산 조건은 걸린 채) */
export async function countAccessFilters(ctx: Ctx, q: AccessListQuery = {}): Promise<Record<AccessFilter | 'all', number>> {
  requireAccess(ctx)
  const [all, unconfirmed, abroad] = await Promise.all([
    prisma.accessLocation.count({ where: accessWhere(q, []) }),
    prisma.accessLocation.count({ where: accessWhere(q, ['unconfirmed']) }),
    prisma.accessLocation.count({ where: accessWhere(q, ['abroad']) }),
  ])
  return { all, unconfirmed, abroad }
}

/**
 * 접속 위치 목록 — 기록 탭(필터 · 최근 순)과 임직원 · 자산 상세 구획(최근 5줄)이 같이 쓴다. 꺼져 있어도 받은 기록은 보인다(1년 보관).
 */
export async function listAccessLocations(ctx: Ctx, q: AccessListQuery = {}): Promise<AccessListDto> {
  requireAccess(ctx)
  const where = accessWhere(q, q.filters ?? [])
  const [rows, total, mode] = await Promise.all([
    prisma.accessLocation.findMany({
      where, orderBy: [{ at: 'desc' }, { id: 'asc' }], take: Math.min(q.take ?? 200, 500),
      include: { workLocation: { select: { name: true, country: true } } },
    }),
    prisma.accessLocation.count({ where }),
    accessLocationMode(),
  ])
  const [names, assets, actor] = await Promise.all([
    listPersonNames(ctx, rows.map((r) => r.personId)),
    listAssetBriefs(ctx, rows.flatMap((r) => (r.assetId ? [r.assetId] : []))),
    actorNameLabeler(rows.map((r) => r.reviewedBy)),
  ])
  return {
    on: mode.on,
    total,
    rows: rows.map((r) => {
      const a = r.assetId ? assets.get(r.assetId) : undefined
      return {
        id: r.id, at: kstStamp(r.at), person: { id: r.personId, name: names.get(r.personId) ?? '' },
        asset: a ? { id: a.id, assetNo: a.assetNo } : null,
        region: regionText(r.country, r.city), place: r.workLocation?.name ?? null, source: r.source, status: r.status,
        review: r.reviewResult && r.reviewedAt ? { result: r.reviewResult, at: kstToday(r.reviewedAt), by: actor(r.reviewedBy) } : null,
      }
    }),
  }
}

/**
 * 예시 CSV(리뷰 R-235) — 파일 형식 안내 문장 대신 받는 파일(design-system v3.9). 머리는 화면 말 열 이름, 값은 지어낸 계정(example.com) ·
 * 문서용 IP(RFC 5737)뿐이고 원장 값은 없다(임직원 가져오기 예시와 같은 꼴, 07-permissions "내려받기 지점").
 */
export function getAccessImportTemplate(ctx: Ctx): { body: string; filename: string } {
  if (!canSeeAccessLocation(ctx)) throw new NotFound()
  return {
    filename: 'remote-access-example.csv',
    body: toCsv(['시각', '계정', '출발지 IP', '기기'], [
      ['2026-12-01 09:02', 'kim.minsu@example.com', '203.0.113.10', 'NB-0001'],
      ['2026-12-01 21:40', 'lee.jiwon@example.com', '198.51.100.24', ''],
    ]),
  }
}

/**
 * 가져오기 첫 단계 "출처" 칸의 기본값 — 지난번 가져온 기록의 출처(리뷰 R-235, 디자인 합의: 설치처는 대개 제품 하나라 두 번째부터는
 * 고를 일이 없게). 처음이면 null(칸을 비워 두고 고르게 한다).
 */
export async function findLastAccessSource(ctx: Ctx): Promise<RemoteAccessSourceDto | null> {
  requireAccess(ctx)
  const last = await prisma.accessLocation.findFirst({ orderBy: { createdAt: 'desc' }, select: { source: true } })
  return last?.source ?? null
}

/**
 * 관리자 설정 › 외부 연동 "원격 접속 기록" 줄(리뷰 R-235, 13-278 줄 꼴) — 접속 위치를 켰을 때만. 조회 API 어댑터가 아직 없어 가져오기로만
 * 넣으므로 마지막으로 넣은 시각만 돌려준다. 최고 관리자 화면이라 권한은 부르는 쪽(일반 설정 화면)이 본다.
 */
export async function findRemoteAccessIntegration(): Promise<{ lastImportedAt: string | null } | null> {
  if (!(await accessLocationMode()).on) return null
  const last = await prisma.accessLocation.findFirst({ orderBy: { createdAt: 'desc' }, select: { createdAt: true } })
  return { lastImportedAt: last ? kstToday(last.createdAt) : null }
}

/** 미확인 수 — 대시보드 오늘 할 일 "해외 접속 n건". 꺼져 있으면 null(03-flows 30 "끄기" — 칸을 그리지 않는다, 13-377 ② · 리뷰 430) */
export async function countUnconfirmedAccess(ctx: Ctx): Promise<number | null> {
  requireAccess(ctx)
  if (!(await accessLocationMode()).on) return null
  return prisma.accessLocation.count({ where: { status: 'UNCONFIRMED' } })
}

/**
 * 미확인 줄 확인(03-flows 30 "확인") — 결과(업무 승인됨 · 이상 있음) + 메모(이상 있음이면 필수, 500자). 로그 점검과 같은 창이 결과를
 * `OK` · `ISSUE` 로 보내고 여기서 `APPROVED` · `ISSUE` 로 적는다. 줄 고치기와 `ACCESS_LOCATION_REVIEW` 가 한 트랜잭션. 미확인 줄만.
 */
export async function confirmAccessLocation(
  ctx: Ctx, input: { id: string; result: 'OK' | 'ISSUE'; memo: string }, now = new Date(),
): Promise<void> {
  requireAccess(ctx)
  await requireOn()
  const bad = accessMemoError(input.result, input.memo)
  if (bad === 'required') throw new Invalid(ko.reviewMemoRequired)
  if (bad === 'tooLong') throw new Invalid(ko.reviewMemoTooLong)
  const result = input.result === 'OK' ? 'APPROVED' : 'ISSUE'
  const memo = input.memo.trim() || null
  await prisma.$transaction(async (tx) => {
    const row = await tx.accessLocation.findUnique({ where: { id: input.id } })
    if (!row) throw new NotFound(input.id)
    if (row.status !== 'UNCONFIRMED') throw new Conflict(row.status === 'REVIEWED' ? ko.access.reviewDone : ko.access.reviewNotNeeded)
    const { count } = await tx.accessLocation.updateMany({
      where: { id: input.id, status: 'UNCONFIRMED' },
      data: { status: 'REVIEWED', reviewResult: result, reviewMemo: memo, reviewedBy: ctx.userId, reviewedAt: now },
    })
    if (count === 0) throw new Conflict(ko.access.reviewDone)
    await writeChangeLog(tx, ctx, {
      entity: 'access_location', entityId: row.id, type: 'ACCESS_LOCATION_REVIEW', label: `${ko.access.reviewTitle} · ${kstStamp(row.at)}`,
      action: 'UPDATE',
      before: { status: 'UNCONFIRMED' },
      after: { status: 'REVIEWED', reviewResult: result, reviewMemo: memo, region: regionText(row.country, row.city) },
    })
  })
}

/** 접속 위치 기록의 보관 기간(13-257 ⑥) — 로그인 이력과 같다 */
const ACCESS_RETAIN_YEARS = 1

/**
 * 보관 기간 정리 — `access_location` 1년(05-operations "보관 기간 정리 작업"). 로그인 이력 정리와 같은 기준(한국 날짜 1년 전 00:00 보다
 * 이른 줄)으로 한 번에 지우고, 지운 건수만 `change_log` `ACCESS_LOCATION_PURGE` 에 남긴다. 꺼져 있어도 돈다.
 */
export async function runAccessLocationCleanup(now = new Date()): Promise<{ deleted: number; before: string }> {
  const before = shiftDayYears(kstToday(now), -ACCESS_RETAIN_YEARS)
  const deleted = await prisma.$transaction(async (tx) => {
    const r = await tx.accessLocation.deleteMany({ where: { at: { lt: kstDayStart(before) } } })
    if (r.count === 0) return 0
    await writeSystemChangeLog(tx, {
      entity: 'access_location', entityId: before, type: 'ACCESS_LOCATION_PURGE',
      label: `접속 위치 기록 ${r.count}건 삭제 — ${before} 이전(보관 ${ACCESS_RETAIN_YEARS}년)`,
      action: 'DELETE', before: { count: r.count, before },
    })
    return r.count
  })
  return { deleted, before }
}
