import type { AdminHeadDto } from '@/core/app/settings/admin-head'
import { settingsText as t } from '@/core/locales/ko'
import { SettingsSearch } from './settings-search'
import { Tabs } from './tabs'

/**
 * 관리자 설정의 머리(screens.md "관리자 설정", 시안 AdminSettings, 단계 U-6) — 제목 · 설명 · 설정 검색, 그 아래
 * "내 권한 그룹 · 이 화면에서 관리할 수 있는 항목 · 조회만 가능한 항목" 한 줄, 그 아래 탭. **권한이 없는 탭은 받지 않는다**
 * — `adminSettingsHead` 가 이미 걸렀다. 조회만 가능한 탭에는 "조회" 꼬리표가 붙는다.
 */
export function AdminSettingsHead({ head, current, locale }: { head: AdminHeadDto; current: string; locale: string }) {
  const manage = head.tabs.filter((x) => !x.readOnly).map((x) => x.label)
  const readOnly = head.tabs.filter((x) => x.readOnly).map((x) => x.label)
  return (
    <>
      <header className="settings__head settings__head--search">
        <div>
          <h1>{t.adminTitle}</h1>
          <p>{t.adminHelp}</p>
        </div>
        <SettingsSearch items={head.search} locale={locale} />
      </header>
      <dl className="settings__strip">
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
          <dd>{readOnly.length > 0 ? readOnly.join(' · ') : t.none}</dd>
        </div>
      </dl>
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
