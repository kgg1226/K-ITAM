// 기능 켜고 끄기 — 등록(slot)과 기능 목록 · 스키마 기본값이 맞는지, 꺼진 기능의 줄이 모음 함수에서 빠지는지(03-flows 37 · 리뷰 R-287)
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { slots } from '@/modules'
import { adminSettingsTabs, allJobs, allNavs, featureFootprint, navItems, panelsOf, todayOf, settingsOf, tabsOf } from '@/core/slots'
import { CHECK_TASKS } from '@/core/domain/periodic-check'
import { checkFeatureOf } from '@/core/domain/check-defs'
import { INSTANT_TARGET_FEATURE } from '@/modules/evidence/rules'
import { canCheckTask } from '@/core/domain/auth/policy'
import { asCtx } from '@/tests/ctx'
import { MAX_LEVEL } from '@/core/domain/auth/ctx'
import { common } from '@/core/locales/ko'
import { DEFAULT_ON, FEATURES, isFeatureId, isToggleable, featureOfPath, type FeatureId } from '@/core/domain/features'
import { asSuper } from '@/tests/ctx'

const ROOT = join(__dirname, '..', '..')
const withFeatures = (on: FeatureId[]) => ({ ...asSuper('arch-features'), features: new Set(on) })

describe('등록의 기능 칸', () => {
  it('모든 모듈이 있는 기능을 적었고, 줄마다 바꾼 기능도 있는 기능이다', () => {
    const bad: string[] = []
    for (const s of slots) {
      if (!isFeatureId(s.feature)) bad.push(`${s.id}: ${String(s.feature)}`)
      const items = [...(s.navs ?? []), ...(s.jobs ?? []), ...(s.panels ?? []), ...(s.settings ?? []), ...(s.search ?? []), ...(s.assetActions ?? [])]
      for (const x of items) if (x.feature !== undefined && !isFeatureId(x.feature)) bad.push(`${s.id}: ${x.feature}`)
    }
    expect(bad).toEqual([])
  })

  it('끌 수 있는 기능마다 등록된 줄이 하나 이상 있다 — 꺼도 아무것도 숨지 않는 기능을 두지 않는다', () => {
    const used = new Set([...allNavs(), ...allJobs()].map((x) => x.feature))
    for (const s of slots) used.add(s.feature)
    // 정기 점검 줄도 등록된 줄이다(core/domain/check-defs.ts 업무 정의의 `feature`) — 보안과 심사의 점검 줄만 가진 기능(리뷰 R-255)
    for (const t of CHECK_TASKS) used.add(checkFeatureOf(t) ?? undefined)
    // 즉시 내보내기 대상 줄도 숨는 자리다(modules/evidence/rules.ts `INSTANT_TARGET_FEATURE`) — 내보내기 대상 하나만 가진 기능(리뷰 R-279)
    for (const f of Object.values(INSTANT_TARGET_FEATURE)) used.add(f)
    const empty = FEATURES.filter((f) => f.group !== 'BASIC' && !used.has(f.id)).map((f) => f.id)
    expect(empty).toEqual([])
  })

  it('메뉴 주소가 끌 수 있는 기능의 주소 꼴에 들면, 그 메뉴의 기능과 같다 — 메뉴는 보이는데 열면 404 가 되지 않게', () => {
    const bad = allNavs()
      .map((n) => ({ href: n.href, path: featureOfPath(`/ko${n.href}`), feature: n.feature ?? null }))
      .filter((n) => n.path !== null && n.path !== n.feature)
    expect(bad).toEqual([])
  })

  it('스키마 기본값(featuresOn)이 처음 설치 값과 같다 — 02-data-model', () => {
    const schema = readFileSync(join(ROOT, 'prisma/schema/core-setting.prisma'), 'utf8')
    const m = /featuresOn\s+String\[\]\s+@default\(\[([^\]]*)\]\)/.exec(schema)
    expect(m, 'featuresOn 줄이 없다').not.toBeNull()
    expect(m![1]!.split(',').map((x) => x.trim().replace(/"/g, ''))).toEqual(DEFAULT_ON)
  })
})

describe('꺼진 기능의 줄은 모음 함수에서 빠진다', () => {
  const all = withFeatures([...DEFAULT_ON])
  const none = withFeatures([])

  it('메뉴 — 보안 지원 종료 · 실사 · 네트워크 구성도 · 의견함', () => {
    const hrefs = (c: typeof all) => new Set(navItems(c).map((n) => n.href))
    for (const h of ['/eol', '/audit', '/network-map', '/feedback']) {
      const inAll = hrefs(all).has(h) || allNavs().some((n) => n.href === h && n.group)
      expect([h, inAll]).toEqual([h, true])
      expect([h, hrefs(none).has(h)]).toEqual([h, false])
    }
    // 탭으로 든 화면도 빠진다
    for (const h of ['/eol', '/audit']) {
      const n = allNavs().find((x) => x.href === h)!
      if (n.group) expect(tabsOf(none, n.group).some((t) => t.href === h)).toBe(false)
    }
    // 기본 기능의 메뉴는 그대로
    expect(hrefs(none).has('/exports')).toBe(true)
  })

  it('조각 — 의견 보내기 버튼 · 오늘 할 일 실사는 빠지고, 최근 변경(기본)은 남는다', () => {
    expect(panelsOf(none, 'top.actions').length).toBeLessThan(panelsOf(all, 'top.actions').length)
    expect(todayOf(none).length).toBeLessThan(todayOf(all).length)
    expect(panelsOf(none, 'dashboard.soon').length).toBe(panelsOf(all, 'dashboard.soon').length)
  })

  it('설정 검색은 켠 기능의 것만 — 끌 수 있는 기능의 항목은 모두 꺼졌을 때 없다', () => {
    const offItems = slots.flatMap((s) => (s.settings ?? []).filter((i) => DEFAULT_ON.includes(i.feature ?? s.feature)).map((i) => i.href))
    const shown = new Set(settingsOf(none).map((i) => i.href))
    expect(offItems.filter((h) => shown.has(h))).toEqual([])
  })

  it('예약 작업은 기능을 달고 있다 — 월간 묶음 셋은 월간 내보내기, 의견 정리는 의견함', () => {
    const f = new Map(allJobs().map((j) => [j.name, j.feature]))
    expect([f.get('export-monthly'), f.get('export-catch-up'), f.get('export-cleanup'), f.get('feedback-cleanup')])
      .toEqual(['monthly-export', 'monthly-export', 'monthly-export', 'feedback'])
  })
})

describe('기능 탭 · 확인 창 숫자 · 점검 줄 (2차)', () => {
  it('기능 탭은 최고 관리자에게만, 회사 정보 다음에 있다', () => {
    const su = adminSettingsTabs(withFeatures([...DEFAULT_ON])).map((x) => x.href)
    expect(su.indexOf('/settings/admin/features')).toBe(su.indexOf('/settings/admin/company') + 1)
    expect(adminSettingsTabs(asCtx('arch-admin', MAX_LEVEL)).some((x) => x.href === '/settings/admin/features')).toBe(false)
  })

  it('확인 창 숫자 — 보안 지원 종료는 탭 1 · 자산 상세 구획(종료일) 1, 자산 실사는 정기 점검 1줄, 기본 기능은 다른 기능과 겹치지 않는다', () => {
    expect(featureFootprint('eol')).toMatchObject({ menus: 0, tabs: 1 })
    expect(featureFootprint('eol').assetParts).toBeGreaterThanOrEqual(1)
    expect(featureFootprint('inventory-audit').checks).toBe(1)
    expect(featureFootprint('monthly-export')).toEqual({ menus: 0, tabs: 0, checks: 1, assetParts: 0, cards: 0 })
    expect(featureFootprint('network-map')).toMatchObject({ menus: 1, checks: 1 })
  })

  it('점검 줄의 기능은 모두 끌 수 있는 기능이고, 꺼지면 그 줄을 볼 수 없다', () => {
    for (const task of CHECK_TASKS) {
      const f = checkFeatureOf(task)
      if (!f) continue
      // 운영 묶음은 처음부터 켜져 있고, 보안과 심사 묶음(리뷰 R-255 부터)은 켜야 보인다
      expect(isFeatureId(f) && isToggleable(f as FeatureId)).toBe(true)
      expect(canCheckTask(withFeatures([...DEFAULT_ON, f as FeatureId]), task as never)).toBe(true)
      expect(canCheckTask(withFeatures([]), task as never)).toBe(false)
    }
  })

  it('기능마다 화면 이름 · 설명이 있다(locales)', () => {
    for (const f of FEATURES) {
      expect([f.id, typeof common.features.name[f.id]]).toEqual([f.id, 'string'])
      expect([f.id, typeof common.features.desc[f.id]]).toEqual([f.id, 'string'])
    }
    expect(common.features.offTitle('자산 실사')).toBe('자산 실사를 끕니다')
    expect(common.features.offTitle('의견함')).toBe('의견함을 끕니다')
  })
})
