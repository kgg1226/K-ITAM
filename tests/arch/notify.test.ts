// 알림 종류의 정본은 03-flows 17 의 표다. 코드의 세 자리 — 화면의 말(core/locales), 받을 수 있는 사람
// (policy 의 canReceive), Slack 기본 5종(app_setting 칸의 기본값) — 이 그 표와 같은지 본다.
// 표만 고치거나 코드만 고치면 여기서 빨개진다.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ANOMALY_KINDS, NOTIFY_KINDS, slackKindsOf } from '@/core/domain/notify/kinds'
import { RECEIVE_AREA, canReceive, isAssignableKind, type ReceiveRule } from '@/core/domain/auth/policy'
import { AREAS, type Area, type Level } from '@/core/domain/auth/ctx'
import { common } from '@/core/locales/ko'
import { ASSET_MANAGER, asCtx, asSuper, asUser } from '@/tests/ctx'
import { readDoc } from './doc-text'

const ROOT = process.cwd()
const LEVEL_WORD: Record<string, 1 | 2 | 3> = { 조회: 1, 수정: 2, 삭제: 3 }

/**
 * 표의 "받을 수 있는 권한" 칸 — "`loss` 수정" 처럼 항목 · 단계, 또는 "최고 관리자"(2026-11-24, 05-questions U3-10).
 * 읽을 수 없는 말이면 null — 아래 검사가 그 줄을 짚는다.
 */
function needOf(raw: string): ReceiveRule | null {
  const cell = raw.replace(/\*\*/g, '').trim()
  if (cell === '최고 관리자') return 'SUPERADMIN'
  // 단계 U-5 의 세 줄 — 받는 사람을 객체가 정한다(03-flows 17 "단계 U 에서 더한 알림")
  if (cell.startsWith('최고 관리자 전원')) return 'ALL_SUPERADMINS'
  if (cell.startsWith('지정된 사람')) return 'TARGET'
  // 의견 처리(2026-12-01 리뷰 R-46) — 의견을 적은 로그인 계정 한 명(03-decisions 13-113)
  if (cell.startsWith('적은 로그인 계정')) return 'WRITER'
  const area = (s: string) => {
    const m = /`(\w+)` (조회|수정|삭제)/.exec(s)
    return m && (AREAS as readonly string[]).includes(m[1]!) ? { area: m[1] as Area, level: LEVEL_WORD[m[2]!]! } : null
  }
  if (cell.startsWith('그 소프트웨어의 관리 책임자')) {
    const fallback = area(cell)
    return fallback ? { manager: true, ...fallback } : null
  }
  const m = /^`(\w+)` (조회|수정|삭제)$/.exec(cell)
  return m ? area(cell) : null
}

/** 03-flows 17 "알림 종류와 받을 수 있는 사람" 표의 줄. */
function flowsTable() {
  const md = readDoc('docs/design/03-flows.md')
  const at = md.indexOf('## 17 알림')
  if (at < 0) throw new Error('03-flows 에서 "17 알림" 절을 찾지 못했다')
  return md
    .slice(at)
    .split('\n')
    .filter((l) => /^\| `[A-Z_]+` \|/.test(l))
    .map((l) => {
      const c = l.split('|').map((x) => x.trim())
      return { kind: c[1]!.replace(/`/g, ''), label: c[2]!, need: c[3]!, slack: c[5] === '보냄', always: c[5] === '항상' }
    })
}

/** app_setting.notifyChannels 칸의 기본값(스키마). 마이그레이션이 같은 값을 넣는다. */
function slackDefault() {
  const prisma = readFileSync(join(ROOT, 'prisma/schema/core-setting.prisma'), 'utf8')
  const m = /notifyChannels\s+Json\s+@default\("((?:[^"\\]|\\.)*)"\)/.exec(prisma)
  if (!m) throw new Error('core-setting.prisma 에서 notifyChannels 의 기본값을 찾지 못했다')
  return slackKindsOf(JSON.parse(m[1]!.replace(/\\"/g, '"')))
}

describe('알림 종류 — 03-flows 17 의 표와 코드가 같다', () => {
  const rows = flowsTable()

  it('표를 읽었다 — 13종이 코드의 목록과 같은 순서로 있다', () => {
    expect(rows.map((r) => r.kind)).toEqual([...NOTIFY_KINDS])
  })

  it('화면의 말이 표와 같다', () => {
    for (const r of rows) expect(common.notifyKind[r.kind as (typeof NOTIFY_KINDS)[number]], r.kind).toBe(r.label)
  })

  it('받을 수 있는 권한이 표와 같다 — 정책 함수가 표의 칸을 따른다', () => {
    for (const r of rows) {
      const kind = r.kind as (typeof NOTIFY_KINDS)[number]
      const need = needOf(r.need)
      expect(need, `${r.kind}: 읽을 수 없는 칸 "${r.need}"`).not.toBeNull()
      expect(RECEIVE_AREA[kind], r.kind).toEqual(need)
      // 아무 권한도 없는 일반 임직원은 받는 계정으로 고를 수 없다(E-3)
      expect(canReceive(asUser('u'), kind), r.kind).toBe(false)
      // 지정된 사람 · 적은 사람에게만 가는 종류는 아무도 고르지 않는다 — 최고 관리자도. 그 밖은 최고 관리자가 모두 받을 수 있다(E-4)
      expect(canReceive(asSuper('u'), kind), r.kind).toBe(need !== 'TARGET' && need !== 'WRITER')
      expect(isAssignableKind(kind), r.kind).toBe(need !== 'TARGET' && need !== 'ALL_SUPERADMINS' && need !== 'WRITER')
      if (need === null || typeof need === 'string') continue
      // 그 단계면 받고, 한 단계 아래면 받지 않는다 — 위 단계가 아래를 포함한다(03-decisions 7-1)
      expect(canReceive(asCtx('u', { [need.area]: need.level }), kind), `${r.kind} ${r.need}`).toBe(true)
      expect(canReceive(asCtx('u', { [need.area]: (need.level - 1) as Level }), kind), `${r.kind} 한 단계 아래`).toBe(false)
    }
  })

  it('기본 그룹 "자산 담당자" 는 옛 ADMIN 과 같은 종류를 받는다 — 마이그레이션 전후로 받는 사람이 같다', () => {
    const got = rows.filter((r) => canReceive(asCtx('u', ASSET_MANAGER), r.kind as (typeof NOTIFY_KINDS)[number])).map((r) => r.kind)
    // 할당·해제 요청(단계 U-5)은 새 종류다 — 옛 ADMIN 도 계정을 할당 · 해제했으므로 받을 사람에 든다
    expect(got).toEqual(['LOST_REPORTED', 'WIPE_REQUIRED', 'AUDIT_ESCALATED', 'EXPORT_FAILED', 'EOL_SCHEMA', 'EXPIRY_DAILY', 'EXPORT_READY', 'ACCOUNT_REQUEST'])
  })

  it('검사가 일한다 — 칸의 말을 읽는다', () => {
    expect(needOf('`loss` 수정')).toEqual({ area: 'loss', level: 2 })
    expect(needOf('최고 관리자')).toBe('SUPERADMIN')
    expect(needOf('자산 담당자 · 시스템 운영자')).toBeNull()
    expect(needOf('`losses` 수정')).toBeNull()
    expect(needOf('**적은 로그인 계정 한 명** (끌 수 없다)')).toBe('WRITER')
    expect(needOf('**그 소프트웨어의 관리 책임자.** 없으면 `software` 수정 — 받는 계정으로 정한 사람')).toEqual({ manager: true, area: 'software', level: 2 })
    expect(needOf('**그 소프트웨어의 관리 책임자.** 없으면 받는 계정')).toBeNull()
    expect(needOf('**최고 관리자 전원** (끌 수 없다)')).toBe('ALL_SUPERADMINS')
    expect(needOf('**지정된 사람 한 명** (끌 수 없다)')).toBe('TARGET')
  })

  it('Slack 기본 종류가 표의 "보냄" 과 같다 — 목록은 설정 값의 기본값 한 곳에 있다', () => {
    expect(slackDefault().sort()).toEqual(rows.filter((r) => r.slack).map((r) => r.kind).sort())
    expect(slackDefault()).toHaveLength(5)
  })

  it('메신저 "항상" 은 끌 수 없는 이상 행위 알림 셋과 같다 — 설정 값의 목록 밖이다(13-311)', () => {
    expect(rows.filter((r) => r.always).map((r) => r.kind)).toEqual([...ANOMALY_KINDS])
    for (const k of ANOMALY_KINDS) {
      expect(slackDefault(), k).not.toContain(k)
      expect(RECEIVE_AREA[k], k).toBe('ALL_SUPERADMINS')
    }
  })

  it('마이그레이션이 같은 기본값을 넣는다', () => {
    const sql = readFileSync(join(ROOT, 'prisma/migrations/20261119034905_notification_inbox/migration.sql'), 'utf8')
    const want = JSON.stringify({ slack: rows.filter((r) => r.slack).map((r) => r.kind) })
    expect(sql).toContain(`SET DEFAULT '${want}'`)
  })
})
