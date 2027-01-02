import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { canManageAccessLocation } from '@/core/domain/auth/policy'
import { pickMany, type QueryValue } from '@/core/domain/multi-filter'
import { orNotFound } from '@/core/http/page-guard'
import { kstToday } from '@/core/domain/day'
import { myAccount } from '@/core/app/account/names'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { StatusFilter } from '@/core/ui/status-filter'
import { FilterBar } from '@/core/ui/filter-bar'
import { ListEmpty } from '@/core/ui/list-empty'
import { accessLocationHref, accessSettingHref, importHref } from '@/core/ui/links'
import { ACCESS_FILTERS, countAccessFilters, listAccessLocations } from '../service'
import { ko } from '../locales/ko'
import { AccessCredit, AccessRows } from './access-rows'

const t = ko.access
const one = (v: QueryValue) => (typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v) ? v : undefined)

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: t.title }

/**
 * 기록 › "접속 위치" 탭(screens "접속 위치", 03-flows 30). 표(일시 · 사람 · 지역 · 자산 · 근무지 · 확인) + 필터 "미확인" · "해외" + 머리의
 * 머리 ⋯ "가져오기"(켜져 있을 때만, screens "접속 위치"). 임직원 · 자산 상세 구획의 "전체 n건 →" 이 사람 · 자산을 건 채 온다. 로그인 이력 조회 권한이 없으면 404.
 * 표 아래 한 줄은 IP 위치 DB 의 표시 의무(CC BY 4.0, 06-tech-choices)다.
 */
export default async function AccessListPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ filter?: QueryValue; person?: QueryValue; asset?: QueryValue }>
}) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const q = await props.searchParams
  const filters = pickMany(q.filter, ACCESS_FILTERS)
  const scope = { personId: one(q.person), assetId: one(q.asset) }
  const [list, counts] = await Promise.all([
    orNotFound(listAccessLocations(ctx, { ...scope, filters })),
    orNotFound(countAccessFilters(ctx, scope)),
  ])
  const me = (await myAccount(ctx.userId))?.name || '—'
  const base = accessLocationHref(locale)
  const keep = { ...(scope.personId ? { person: scope.personId } : {}), ...(scope.assetId ? { asset: scope.assetId } : {}) }

  return (
    <section className="access-list">
      <Tabs items={tabsOf(ctx, '/settings/access-location')} current="/settings/access-location" locale={locale} />
      <PageHead
        title={t.title} count={list.total}
        primary={canManageAccessLocation(ctx) ? <Link className="btn" href={accessSettingHref(locale)}>{t.settingOpen}</Link> : undefined}
        more={list.on ? [{ label: t.importOpen, href: importHref(locale, 'access') }] : undefined}
      />
      <FilterBar label={t.title} buttons={(
        <StatusFilter
          path={base} param="filter" selected={filters} label={t.title} keep={keep} overlappable
          items={[
            { value: null, label: t.filterAll, count: counts.all },
            { value: 'unconfirmed', label: t.filterUnconfirmed, count: counts.unconfirmed },
            { value: 'abroad', label: t.filterAbroad, count: counts.abroad },
          ]}
        />
      )} />
      {list.rows.length === 0 ? (
        <ListEmpty filtered={filters.length > 0 && counts.all > 0} empty={t.empty} resetHref={accessLocationHref(locale, keep)} />
      ) : (
        <AccessRows rows={list.rows} who="all" locale={locale} on={list.on} today={kstToday()} me={me} />
      )}
      <AccessCredit />
    </section>
  )
}
