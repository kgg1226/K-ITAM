import type { AdminHeadDto } from '@/core/app/settings/admin-head'
import { settingsText as t } from '@/core/locales/ko'
import { PageHead } from './page-head'
import { SettingsSearch } from './settings-search'
import { Tabs } from './tabs'
import { ReleaseHead } from './release-head'

/**
 * 관리자 설정의 머리(screens.md "관리자 설정", 시안 AdminSettings, 단계 U-6) — 제목 · 설명 · 설정 검색(`PageHead` 의 주 버튼 자리), 그 아래
 * 제목 아래 버전 줄 · "업데이트 확인" 줄(13-315 · 리뷰 R-267), 그 아래
 * "내 권한 그룹 · 이 화면에서 관리할 수 있는 항목 · 조회만 가능한 항목" 한 줄(조회만 가능한 항목이 있을 때만), 그 아래 탭. **권한이 없는 탭은 받지 않는다**
 * — `adminSettingsHead` 가 이미 걸렀다. 조회만 가능한 탭에는 "조회" 꼬리표가 붙는다.
 */
export function AdminSettingsHead({ head, current, locale }: { head: AdminHeadDto; current: string; locale: string }) {
  const manage = head.tabs.filter((x) => !x.readOnly).map((x) => x.label)
  const readOnly = head.tabs.filter((x) => x.readOnly).map((x) => x.label)
  return (
    <>
      <PageHead title={t.adminTitle} primary={<SettingsSearch items={head.search} locale={locale} />} />
      <ReleaseHead r={head.release} />
      {readOnly.length > 0 && <dl className="settings__strip">
        <div>
          <dt>{t.myGroups}</dt>
          <dd>{head.groups.length > 0 ? head.groups.join(' · ') : t.none}</dd>
        </div>
        <div>
          <dt>{t.canManage}</dt>
          <dd>{manage.length > 0 ? manage.join(' · ') : t.none}</dd>
        </div>
        <div>
          <dt>{t.readOnly}</dt>
          <dd>{readOnly.join(' · ')}</dd>
        </div>
      </dl>}
      <Tabs
        items={head.tabs}
        current={current}
        locale={locale}
        always
        marks={Object.fromEntries(head.tabs.filter((x) => x.readOnly).map((x) => [x.href, t.readTag]))}
      />
    </>
  )
}
