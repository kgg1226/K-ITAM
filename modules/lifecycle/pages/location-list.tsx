import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { orNotFound } from '@/core/http/page-guard'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { assetListHref, locationsHref } from '@/core/ui/links'
import { listInstallLocations } from '../service'
import { ko } from '../locales/ko'
import { LocationAdd, LocationRowActions } from './location-editor'

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: ko.location.title }

/**
 * 설정 "설치 위치"(screens "설치 위치", 03-flows 26 "설치 위치 목록", 03-decisions 13-316 · 리뷰 R-268, 기준 그림 `mockup/system-location-1222/` 1안).
 * 분류 · 속성 정의와 같은 묶음의 탭. 표 = 이름 · 보호구역 · 자산 수(누르면 그 위치로 거른 자산 목록). 추가는 머리 주 버튼(`?new=1`),
 * 고치기는 줄 끝 "수정"(`?edit=<id>` — 그 줄 아래 칸). `classification` 보기가 없으면 404.
 */
export default async function LocationListPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ new?: string; edit?: string }>
}) {
  const ctx = await requireCtx()
  const [{ locale }, q] = await Promise.all([props.params, props.searchParams])
  const list = await orNotFound(listInstallLocations(ctx))
  const w = ko.location
  const adding = list.canManage && q.new === '1'
  const base = locationsHref(locale)

  return (
    <section className="locations">
      <Tabs items={tabsOf(ctx, '/settings/locations')} current="/settings/locations" locale={locale} />
      <PageHead
        title={w.title}
        primary={list.canManage ? <Link className="btn btn--primary" href={locationsHref(locale, { new: '1' })}>{w.add}</Link> : undefined}
      />
      {adding && <LocationAdd base={base} />}
      {list.rows.length === 0 ? (
        <p className="locations__empty">{w.empty}</p>
      ) : (
        <div className="locations__scroll" role="region" aria-label={w.title} tabIndex={0}>
          <table className="locations__table">
            <thead>
              <tr>
                <th scope="col">{w.colName}</th>
                <th scope="col">{w.colZone}</th>
                <th scope="col" className="num">{w.colAssets}</th>
                {list.canManage && <th scope="col"><span className="sr-only">{w.edit}</span></th>}
              </tr>
            </thead>
            <tbody>
              {list.rows.map((r) => (
                <tr key={r.id} data-location={r.name}>
                  <td>{r.name}</td>
                  <td>
                    {r.protectedZone === null
                      ? <span className="tag tag--quiet">{w.needsCheck}</span>
                      : r.protectedZone ? <span className="tag tag--quiet">{w.zoneTag}</span> : null}
                  </td>
                  <td className="num">
                    <Link href={assetListHref(locale, { location: r.id })}>{r.count}</Link>
                  </td>
                  {list.canManage && (
                    <td className="locations__actions">
                      <LocationRowActions row={r} base={base} editing={q.edit === r.id} others={q.edit === r.id ? list.rows.filter((x) => x.id !== r.id).map((x) => x.name) : undefined} />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
