// 알림 종류의 정본은 03-flows 17 의 표다. 코드의 세 자리 — 화면의 말(core/locales), 받을 수 있는 역할
// (policy 의 canReceiveNotification), Slack 기본 5종(app_setting 칸의 기본값) — 이 그 표와 같은지 본다.
// 표만 고치거나 코드만 고치면 여기서 빨개진다.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { NOTIFY_KINDS, slackKindsOf } from '@/core/domain/notify/kinds'
import { canReceiveNotification } from '@/core/domain/auth/policy'
import type { Role } from '@/core/domain/auth/ctx'
import { common } from '@/core/locales/ko'

const ROOT = process.cwd()
const ROLE_WORD: Record<string, Role> = { '자산 담당자': 'ADMIN', '시스템 운영자': 'SUPERADMIN' }

/** 03-flows 17 "알림 종류와 받을 수 있는 역할" 표의 줄. */
function flowsTable() {
  const md = readFileSync(join(ROOT, 'docs/design/03-flows.md'), 'utf8')
  const at = md.indexOf('## 17 알림')
  if (at < 0) throw new Error('03-flows 에서 "17 알림" 절을 찾지 못했다')
  return md
    .slice(at)
    .split('\n')
    .filter((l) => /^\| `[A-Z_]+` \|/.test(l))
    .map((l) => {
      const c = l.split('|').map((x) => x.trim())
      return { kind: c[1]!.replace(/`/g, ''), label: c[2]!, roles: c[3]!.split(' · '), slack: c[5] === '보냄' }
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

  it('표를 읽었다 — 10종이 코드의 목록과 같은 순서로 있다', () => {
    expect(rows.map((r) => r.kind)).toEqual([...NOTIFY_KINDS])
  })

  it('화면의 말이 표와 같다', () => {
    for (const r of rows) expect(common.notifyKind[r.kind as (typeof NOTIFY_KINDS)[number]], r.kind).toBe(r.label)
  })

  it('받을 수 있는 역할이 표와 같다 — 정책 함수가 표의 행을 따른다', () => {
    for (const r of rows) {
      const want = r.roles.map((w) => ROLE_WORD[w]).sort()
      const got = (['USER', 'ADMIN', 'SUPERADMIN'] as Role[])
        .filter((role) => canReceiveNotification({ userId: '', role, personId: null }, r.kind as (typeof NOTIFY_KINDS)[number]))
        .sort()
      expect(got, r.kind).toEqual(want)
    }
  })

  it('Slack 기본 종류가 표의 "보냄" 과 같다 — 목록은 설정 값의 기본값 한 곳에 있다', () => {
    expect(slackDefault().sort()).toEqual(rows.filter((r) => r.slack).map((r) => r.kind).sort())
    expect(slackDefault()).toHaveLength(5)
  })

  it('마이그레이션이 같은 기본값을 넣는다', () => {
    const sql = readFileSync(join(ROOT, 'prisma/migrations/20261119034905_notification_inbox/migration.sql'), 'utf8')
    const want = JSON.stringify({ slack: rows.filter((r) => r.slack).map((r) => r.kind) })
    expect(sql).toContain(`SET DEFAULT '${want}'`)
  })
})
