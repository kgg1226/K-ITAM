import { describe, expect, it } from 'vitest'
import { adminSettingsTabs, profileMenuOf, settingsOf } from '@/core/slots'
import { searchSettings } from '@/core/domain/settings-search'
import { ASSET_MANAGER, asCtx, asSuper } from '@/tests/ctx'

/**
 * 관리자 설정의 탭과 설정 검색은 **같은 권한**으로 걸러진다(step-U U-6 완료 조건, screens.md "관리자 설정").
 * 가짜 등록이 아니라 실제 모듈 등록(`modules/index.ts`)으로 본다 — 접속 보안 탭은 ip-guard 가 끼운다.
 */
describe('관리자 설정 — 탭과 검색이 같은 권한으로 걸러진다', () => {
  const am = asCtx('am', ASSET_MANAGER) // company 조회 · notify 조회 · access_security 없음
  const sec = asCtx('sec', { access_security: 2 })
  const none = asCtx('none', {})

  it('접속 보안 권한이 없는 사람에게 그 탭과 검색 결과가 모두 없다', () => {
    // 라이선스 탭은 `software` 수정으로 연다(단계 U-8 · R-27) — 자산 담당자 기본값에 있다
    expect(adminSettingsTabs(am).map((t) => t.href)).toEqual(['/settings/admin/company', '/settings/admin/notify', '/settings/admin/license'])
    const mine = settingsOf(am)
    expect(mine.some((i) => i.href.startsWith('/settings/ip'))).toBe(false)
    expect(searchSettings(mine, 'IP')).toEqual([])
    expect(searchSettings(mine, '아이피')).toEqual([])
    expect(searchSettings(mine, '차단')).toEqual([])
  })

  it('접속 보안 권한만 있으면 그 탭 하나와 그 검색 결과만 있다', () => {
    expect(adminSettingsTabs(sec)).toEqual([{ href: '/settings/ip', label: '접속 보안', readOnly: false }])
    const found = searchSettings(settingsOf(sec), 'ip').map((i) => i.href)
    expect(found.length).toBeGreaterThan(0)
    expect(found.every((h) => h.startsWith('/settings/ip'))).toBe(true)
  })

  it('조회만 가능한 탭에 "조회" 꼬리표를 달 표시가 붙는다', () => {
    expect(adminSettingsTabs(am).map((t) => [t.href, t.readOnly])).toEqual([
      ['/settings/admin/company', true], ['/settings/admin/notify', true], ['/settings/admin/license', false],
      // 외부 연동 탭은 최고 관리자만(13-383 ① · 리뷰 R-315)
    ])
    expect(adminSettingsTabs(asSuper('su')).map((t) => [t.href, t.readOnly])).toEqual([
      ['/settings/admin/company', false], ['/settings/admin/features', false], ['/settings/admin/integrations', false], ['/settings/admin/notify', false], ['/settings/ip', false], ['/settings/admin/license', false],
      // 권한 관리 탭 둘 — 최고 관리자만
      ['/admin/groups', false], ['/admin/visibility', false],
    ])
  })

  it('볼 수 있는 탭이 없으면 프로필 메뉴에도 관리자 설정이 없다 — 열 수 없는 메뉴는 올리지 않는다', () => {
    expect(adminSettingsTabs(none)).toEqual([])
    expect(profileMenuOf(none).map((m) => m.href)).not.toContain('/settings/admin')
    expect(profileMenuOf(am).map((m) => m.href)).toContain('/settings/admin')
  })

  it('설정 검색에서 "일반" 을 찾으면 개인의 일반 설정만 나온다 — 관리자 설정 탭 이름과 겹치지 않는다(01-structure R-27)', () => {
    const all = settingsOf(asSuper('su'))
    const hits = searchSettings(all, '일반')
    // 개인의 일반 설정은 다 나오고, 관리자 설정의 탭은 하나도 걸리지 않는다
    expect(hits.filter((i) => i.path === '일반 설정').length).toBe(all.filter((i) => i.path === '일반 설정').length)
    expect(hits.some((i) => i.path.startsWith('관리자 설정'))).toBe(false)
    expect(adminSettingsTabs(asSuper('su')).map((t) => t.label)).not.toContain('일반')
  })

  it('권한 관리의 탭과 검색 항목은 최고 관리자에게만 있다', () => {
    const only = ['/admin/groups', '/admin/visibility', '/admin/log', '/admin/users']
    const found = (ctx: Parameters<typeof settingsOf>[0]) => settingsOf(ctx).map((i) => i.href).filter((h) => only.includes(h))
    expect(found(am)).toEqual([])
    expect(found(asSuper('su')).sort()).toEqual([...only].sort())
    expect(adminSettingsTabs(am).filter((t) => only.includes(t.href))).toEqual([])
  })

  it('"슬랙" 과 "Slack" 이 실제 항목에서도 같은 결과를 낸다', () => {
    const all = settingsOf(asSuper('su'))
    const a = searchSettings(all, '슬랙').map((i) => i.label)
    // 메신저 발송은 관리자 설정 한 곳에서만 변경한다(13-391) — 일반 설정 "받을 알림" 은 찾히지 않는다
    expect(a).toEqual(['메신저 발송', '메신저 연결'])
    expect(searchSettings(all, 'Slack').map((i) => i.label)).toEqual(a)
  })
})
