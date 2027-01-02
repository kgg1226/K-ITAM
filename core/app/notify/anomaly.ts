// 이상 행위 알림 셋을 만든다(03-decisions 13-311 · 03-flows 17 "이상 행위 알림 셋", 리뷰 R-263).
// 판정은 core/domain/notify/anomaly.ts 의 순수 함수가 하고, 여기는 기록을 읽어 알림 한 건을 남긴다.
// 부르는 쪽은 **커밋 뒤에** 부른다 — 알림이 실패해도 권한 저장 · 내보내기 · 로그인 기록은 되돌아가지 않는다.
// 알림 실패는 삼킨다(로그만) — 이상 행위를 알리는 일이 본래 일을 막지 않는다.

import { createHash } from 'node:crypto'
import { prisma } from '@/core/infra/db'
import { errFields, log } from '@/core/infra/log'
import type { Ctx } from '@/core/domain/auth/ctx'
import { isSuperadmin } from '@/core/domain/auth/policy'
import { kstStamp } from '@/core/domain/day'
import {
  SPRAY_WINDOW_MS, isSpray, maskAttemptedId, raisedOf, sprayThresholds, type PermSnapshot, type Raised,
} from '@/core/domain/notify/anomaly'
import { showDate } from '@/core/ui/date'
import { AREA_LABEL, LEVEL_LABEL } from '@/core/locales/ko'
import { listAccountNames } from '@/core/app/account/names'
import { actorText } from '@/core/app/access/manager'
import { permsOf, type Db } from '@/core/app/access/perms'
import { notify } from './index'
import { sameText } from '@/core/infra/text-match'

/** 계정들의 지금 모습(역할 · 실제 권한). 권한을 바꾸는 트랜잭션 **안에서** 바꾸기 전과 뒤에 한 번씩 부른다. */
export async function permSnapshots(db: Db, userIds: readonly string[]): Promise<Map<string, PermSnapshot>> {
  const ctxs = await permsOf(db, userIds)
  return new Map([...ctxs].map(([id, c]) => [id, { superadmin: isSuperadmin(c), perms: c.perms }]))
}

/** 전후 모습에서 올라간 계정만 고른다. 바꾼 뒤 없어진 계정은 판정 밖이다. */
export function raisedUsers(before: Map<string, PermSnapshot>, after: Map<string, PermSnapshot>): { userId: string; raised: Raised }[] {
  const out: { userId: string; raised: Raised }[] = []
  for (const [userId, now] of after) {
    const r = raisedOf(before.get(userId), now)
    if (r) out.push({ userId, raised: r })
  }
  return out.sort((a, b) => a.userId.localeCompare(b.userId))
}

const raisedText = (r: Raised) =>
  r.superadmin ? '최고 관리자' : r.areas.map((a) => `${AREA_LABEL[a.area]} ${LEVEL_LABEL[a.to]}`).join(' · ')

/**
 * 권한 상승 — 저장 한 번에 한 건(`PRIVILEGE_RAISED`). 올라간 계정이 없으면 아무것도 하지 않는다.
 * 제목 "{대상} → 최고 관리자 · 수행 {수행자}", 계정이 여럿이면 첫 계정 뒤 "외 n명". 본문에 계정마다 한 줄.
 */
export async function reportPrivilegeRaised(ctx: Ctx, raised: { userId: string; raised: Raised }[], reason: string): Promise<void> {
  if (raised.length === 0) return
  try {
    const [actor, names] = await Promise.all([actorText(ctx), listAccountNames(raised.map((r) => r.userId))])
    const nameOf = (id: string) => names.get(id) ?? `알 수 없음 (${id.slice(0, 8)})`
    const first = raised[0]!
    const more = raised.length > 1 ? ` 외 ${raised.length - 1}명` : ''
    await notify({
      kind: 'PRIVILEGE_RAISED',
      href: '/admin/log',
      title: `${nameOf(first.userId)}${more} → ${raisedText(first.raised)} · 수행 ${actor}`,
      body: [
        `${actor} 님이 권한을 높였습니다.`,
        ...raised.map((r) => `- ${nameOf(r.userId)} → ${raisedText(r.raised)}`),
        `사유: ${reason}`,
        `시각: ${showDate(kstStamp(new Date()))}`,
        '본인이 한 일이 아니면 권한 변경 기록에서 확인하십시오.',
      ].join('\n'),
    })
  } catch (e) {
    log.error({ kind: 'PRIVILEGE_RAISED', ...errFields(e) }, '이상 행위 알림을 남기지 못했다')
  }
}

/**
 * 가림 해제 내보내기(`UNMASKED_EXPORT`). 즉시 내보내기를 가림을 끄고 만든 뒤 부른다. 누르면 그 변경 이력 줄로 간다.
 * 대상 이름 · 행 수만 적는다 — 파일 내용 · 파일 이름은 적지 않는다.
 */
export async function reportUnmaskedExport(ctx: Ctx, input: { targets: string; rows: number; changeLogId: string }): Promise<void> {
  try {
    const actor = await actorText(ctx)
    await notify({
      kind: 'UNMASKED_EXPORT',
      href: `/settings/changes?detail=${input.changeLogId}`,
      title: `${input.targets} · ${input.rows}행 · 수행 ${actor}`,
      body: [
        `${actor} 님이 개인정보 마스킹을 끄고 내보냈습니다.`,
        `대상: ${input.targets} · ${input.rows}행`,
        `시각: ${showDate(kstStamp(new Date()))}`,
        '업무에 필요한 내보내기였는지 확인하십시오.',
      ].join('\n'),
      targetId: input.changeLogId,
    })
  } catch (e) {
    log.error({ kind: 'UNMASKED_EXPORT', ...errFields(e) }, '이상 행위 알림을 남기지 못했다')
  }
}

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex')

/** 한국 시각의 시(時) — `2026122215`. 같은 아이디는 이 단위로 한 건만 알린다. */
function kstHour(now: Date): string {
  return new Date(now.getTime() + 9 * 3_600_000).toISOString().slice(0, 13).replace(/[-T]/g, '')
}

/**
 * 분산 대입 의심(`LOGIN_SPRAY`). 로그인 실패를 남긴 **직후에** 부른다. 같은 입력 아이디(대소문자 무시)의 최근 1시간 실패에서
 * 서로 다른 IP 수 · 실패 수를 세어 기준(설치처 설정값) 이상이면 알린다. 계정은 막지 않는다(03-flows 3, 2026-11-07 결정).
 * 같은 아이디는 한국 시각 한 시간에 한 건 — 열쇠에는 아이디 원문이 아니라 SHA-256 앞부분을 쓴다.
 * @returns 알림을 만들었으면 true
 */
export async function checkLoginSpray(attemptedId: string | null, now = new Date()): Promise<boolean> {
  const id = attemptedId?.trim()
  if (!id) return false
  try {
    const t = sprayThresholds({ LOGIN_SPRAY_MIN_IPS: process.env.LOGIN_SPRAY_MIN_IPS, LOGIN_SPRAY_MIN_FAILS: process.env.LOGIN_SPRAY_MIN_FAILS })
    const rows = await prisma.loginLog.findMany({
      where: { result: 'FAIL', at: { gte: new Date(now.getTime() - SPRAY_WINDOW_MS) }, attemptedId: sameText(id) },
      select: { ip: true },
    })
    const seen = { ips: new Set(rows.map((r) => r.ip)).size, fails: rows.length }
    if (!isSpray(seen, t)) return false
    const made = await notify({
      kind: 'LOGIN_SPRAY',
      href: '/settings/login-log?result=FAIL',
      title: `계정 ${maskAttemptedId(id.toLowerCase())} · IP ${seen.ips}곳 · 실패 ${seen.fails}회`,
      body: [
        `한 계정에 서로 다른 IP ${seen.ips}곳에서 최근 1시간 로그인 실패 ${seen.fails}회가 몰렸습니다(기준 IP ${t.minIps}곳 · 실패 ${t.minFails}회).`,
        '계정은 막지 않았습니다. 로그인 이력에서 실패한 시도를 확인하고, 필요하면 그 계정의 비밀번호를 변경하십시오.',
      ].join('\n'),
      dedupeKey: `login-spray:${sha256(id.toLowerCase()).slice(0, 16)}:${kstHour(now)}`,
    })
    return made !== null
  } catch (e) {
    log.error({ kind: 'LOGIN_SPRAY', ...errFields(e) }, '이상 행위 알림을 남기지 못했다')
    return false
  }
}
