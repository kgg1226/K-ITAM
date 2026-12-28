// 로그인 계정(`user`, Better Auth)을 모듈에 보여 주는 창구. `user` 는 core 소유라 모듈이 prisma 로
// 직접 읽지 않는다(리뷰 01 R-12, 2026-11-09 결정 — 공용으로 열지 않는다). 계정 표에는 이메일·역할이
// 있으므로 **필요한 칸만** 돌려준다.
import { prisma } from '@/core/infra/db'
import { maskLogin, maskName } from '@/core/domain/mask'

const unique = (ids: (string | null | undefined)[]) => [...new Set(ids.filter((x): x is string => Boolean(x)))]

/** 이름만. 5년 보관하는 증적 파일처럼 이메일이 나가면 안 되는 자리가 쓴다(03-flows 15). */
export async function listAccountNames(ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const want = unique(ids)
  if (want.length === 0) return new Map()
  const rows = await prisma.user.findMany({ where: { id: { in: want } }, select: { id: true, name: true } })
  // 이름이 빈 계정은 넣지 않는다 — 부르는 쪽이 "알 수 없음" 으로 적는다. 이메일로 대신하지 않는다.
  return new Map(rows.filter((u) => u.name).map((u) => [u.id, u.name]))
}

/**
 * 로그인한 본인의 이름과 이메일 — 우상단 프로필 메뉴에만 쓴다(rulebook 04-ui "사이드바 묶음": 이름 · 이메일,
 * 메뉴, 로그아웃). 본인의 것이라 따로 인가가 없다. 로그에 남기지 않는다(절대 규칙 9).
 */
export async function myAccount(userId: string): Promise<{ name: string; email: string } | null> {
  return prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true } })
}

/**
 * "이름 (이메일)". 이름이 비었으면 이메일만(screens.md "수행자 표시").
 * `mask` 면 둘 다 가린다 — 즉시 내보내기의 개인정보 가림(03-flows 15 "가림", `core/domain/mask.ts`).
 */
function accountLabel(u: { name: string; email: string }, mask = false): string {
  const name = mask ? maskName(u.name) ?? '' : u.name
  const email = mask ? maskLogin(u.email) ?? '' : u.email
  return name ? `${name} (${email})` : email
}

/**
 * 화면에 적을 계정 표시 — **"이름 (이메일)"**(screens.md "수행자 표시"). 관리자 화면(분실 처리·접속 통제)이
 * 찾은 계정만 쓴다. 이력의 수행자 칸은 못 찾은 경우까지 한 말로 적어야 하므로 아래 `actorLabeler` 를 쓴다.
 */
export async function listAccountLabels(
  ids: (string | null | undefined)[], opts: { mask?: boolean } = {},
): Promise<Map<string, string>> {
  const want = unique(ids)
  if (want.length === 0) return new Map()
  const rows = await prisma.user.findMany({ where: { id: { in: want } }, select: { id: true, name: true, email: true } })
  return new Map(rows.map((u) => [u.id, accountLabel(u, opts.mask)]))
}

/** 수행자가 없는 기록(예약 작업·서버 명령)의 말. */
export const SYSTEM_ACTOR = '시스템'
/** 시드가 남긴 줄(`change_log.source = seed`)의 수행자 — 최초 설치의 기본 계정 만들기(screens "수행자 표시", 03-decisions 13-26) */
export const SEED_ACTOR = '시스템(초기 자료)'
/** 운영 배포가 남긴 줄(`change_log.source = deploy`)의 수행자 — 05-operations "배포 기록과 성공 알림"(03-decisions 13-304 · 리뷰 R-258) */
export const DEPLOY_ACTOR = '자동 배포'
/** 클라우드 사용료 자동 수집이 남긴 줄(`change_log.source = collect`)의 수행자(03-flows 38 · 리뷰 R-288) */
export const COLLECT_ACTOR = '자동 수집'
/** 계정을 찾지 못한 수행자의 말. 뒤에 ID 앞 8자를 붙인다. */
export const UNKNOWN_ACTOR = '알 수 없음'

/** 이름을 찾지 못한 수행자 — ID 앞 8자를 붙여 같은 사람끼리는 묶여 보이게 한다. */
export function unknownActor(id: string): string {
  return `${UNKNOWN_ACTOR} (${id.slice(0, 8)})`
}

/**
 * 이력(`asset_event` · `change_log`)의 수행자 칸에 적을 말을 고르는 함수를 돌려준다(2026-11-18, 04-usage-feedback 1 · 9).
 *
 * - 찾음 → `이름 (이메일)` · 못 찾음 → `알 수 없음 (앞 8자)` · 수행자 없음 → `시스템`
 *
 * **기록에는 ID 만 둔다.** 이름을 기록에 굳혀 넣지 않고, dto 를 만드는 service 가 여기서 한 번에 붙인다 —
 * 화면마다 이름을 찾지 않는다(절대 규칙 2). 한 번의 조회로 묶음 전체를 받는다.
 *
 * `mask` 면 찾은 계정의 이름 · 이메일을 가린다(즉시 내보내기 — 03-flows 15 "가림"). 못 찾음 · 시스템은 가릴 이름이 없어 그대로다.
 */
export async function actorLabeler(
  ids: (string | null | undefined)[], opts: { mask?: boolean } = {},
): Promise<(id: string | null) => string> {
  const labels = await listAccountLabels(ids, opts)
  return (id) => (id === null ? SYSTEM_ACTOR : labels.get(id) ?? unknownActor(id))
}

/**
 * 위와 같되 **이름만** — 5년 보관하는 월간 내보내기의 수행자 열(03-flows 15, 2026-11-18 결정).
 * 이메일을 넣지 않는다. 못 찾거나 이름이 비면 `알 수 없음 (앞 8자)`, 수행자가 없으면 `시스템` — 화면과 같은 규칙이다.
 */
export async function actorNameLabeler(ids: (string | null | undefined)[]): Promise<(id: string | null) => string> {
  const names = await listAccountNames(ids)
  return (id) => (id === null ? SYSTEM_ACTOR : names.get(id) ?? unknownActor(id))
}

/** 이메일. 로그인 이력(시스템 운영자 화면)이 로그인한 계정을 적을 때 쓴다(07-permissions). */
export async function listAccountEmails(ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const want = unique(ids)
  if (want.length === 0) return new Map()
  const rows = await prisma.user.findMany({ where: { id: { in: want } }, select: { id: true, email: true } })
  return new Map(rows.map((u) => [u.id, u.email]))
}

/** 로그인 계정의 이름과 이메일 — 로그인 이력 화면의 계정 칸("이름 · 이메일", 03-decisions 13-42). 찾은 계정만 맵에 있다. */
export type AccountParts = { name: string; email: string }

/** 로그인 이력이 로그인한 계정을 적을 때 — 이름 · 이메일을 따로 준다(화면이 "이름 · 이메일" 로 잇는다). */
export async function listAccountParts(ids: (string | null | undefined)[]): Promise<Map<string, AccountParts>> {
  const want = unique(ids)
  if (want.length === 0) return new Map()
  const rows = await prisma.user.findMany({ where: { id: { in: want } }, select: { id: true, name: true, email: true } })
  return new Map(rows.map((u) => [u.id, { name: u.name, email: u.email }]))
}

/**
 * 입력한 로그인 아이디가 **지금 있는 로그인 계정**인지 — 로그인 이력의 실패 줄을 "비밀번호 틀림" 과 "없는 아이디" 로 가를 때
 * (03-decisions 13-42). 대소문자 · 앞뒤 빈칸은 가리지 않는다. 맵의 열쇠는 접은 값(`normalLogin`)이다. 이 대조는 로그인 이력
 * 권한자의 화면에서만 한다 — 로그인 화면은 없는 아이디와 틀린 비밀번호를 같은 말로 막는다(03-flows 1).
 */
export async function findAccountsByLogin(values: (string | null | undefined)[]): Promise<Map<string, AccountParts>> {
  const want = unique(values.map((v) => (v ? normalLogin(v) : null))).filter((v) => v !== '')
  if (want.length === 0) return new Map()
  const rows = await prisma.user.findMany({
    where: { OR: want.map((email) => ({ email: { equals: email, mode: 'insensitive' as const } })) },
    select: { name: true, email: true },
  })
  return new Map(rows.map((u) => [normalLogin(u.email), { name: u.name, email: u.email }]))
}

/** 로그인 아이디를 견줄 꼴 — 앞뒤 빈칸을 떼고 소문자로 */
export const normalLogin = (v: string) => v.trim().toLowerCase()

/**
 * 수행자 계정에 이어진 사람(`user.personId`) — 수행자 이름을 임직원 상세로 잇는 링크에 쓴다(03-decisions 13-51).
 * 화면에는 **사람 id 만** 나간다 — 계정 id 는 보내지 않는다. 이어진 사람이 없는 계정은 맵에 없다.
 */
export async function actorPersonIds(ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const want = unique(ids)
  if (want.length === 0) return new Map()
  const rows = await prisma.user.findMany({ where: { id: { in: want }, personId: { not: null } }, select: { id: true, personId: true } })
  return new Map(rows.map((u) => [u.id, u.personId!]))
}
