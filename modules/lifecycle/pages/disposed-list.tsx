import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { FilterBar } from '@/core/ui/filter-bar'
import { DateInput } from '@/core/ui/date-input'
import { Pager } from '@/core/ui/pager'
import { showDate } from '@/core/ui/date'
import { isRealDay } from '@/core/domain/day'
import { pageParam, sizeParam } from '@/core/domain/page-range'
import { ASSET_PAGE_SIZE, ASSET_PAGE_SIZES, listDisposedAssets } from '../service'
import { ko } from '../locales/ko'
import { assetHref } from '@/core/ui/links'

type Query = { from?: string; to?: string; page?: string; size?: string }

/**
 * 폐기 목록(03-decisions 13-10 · 03-flows "폐기 확인과 폐기 목록" · R-35) — 자산 화면의 탭 "폐기".
 * 폐기한 자산만 최근 순으로, 월별 내보내기 `폐기 자산.csv` 와 같은 열에 확인서(첨부) 여부를 더해 보인다.
 * 조회 권한 · 공개 범위는 자산 목록과 같다 — 시리얼이 숨김이면 열째 그리지 않는다. 쪽 구분은 자산 목록과 같은 조각.
 */
export default async function DisposedListPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<Query>
}) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const q = await props.searchParams
  // 없는 날이 들어오면 그 칸을 무시한다(screens "필터는 URL 질의로" — 목록에 없는 값은 버린다)
  const from = q.from && isRealDay(q.from) ? q.from : undefined
  const to = q.to && isRealDay(q.to) ? q.to : undefined
  const { rows, total, range, size } = await listDisposedAssets(
    ctx, { from, to }, pageParam(q.page), sizeParam(q.size, ASSET_PAGE_SIZES, ASSET_PAGE_SIZE),
  )
  const sizeKeep = size !== ASSET_PAGE_SIZE ? String(size) : undefined
  // 시리얼 칸은 숨김이면 오지 않는다 — 첫 줄로 가른다(빈 목록이면 열을 그리지 않으므로 상관없다)
  const seeSerial = rows.length > 0 && 'serial' in rows[0]!

  return (
    <section className="disposed">
      <Tabs items={tabsOf(ctx, '/disposed')} current="/disposed" locale={locale} />
      <PageHead title={ko.disposedTitle} desc={ko.disposedHelp} />

      {/* 필터 줄(13-118) — 고르면 곧바로 거른다, "적용" 없음(S-1). 날짜 칸은 2026/11/25 꼴, 다 적고 Enter. 720px 아래에서는 "거르기 n" 으로 접는다 */}
      <FilterBar label={ko.disposedTitle} keep={{ size: sizeKeep }} picked={[from, to].filter(Boolean).length}>
        <div>
          <label htmlFor="from">{ko.disposedFrom}</label>
          <DateInput id="from" name="from" defaultValue={from} />
        </div>
        <div>
          <label htmlFor="to">{ko.disposedTo}</label>
          <DateInput id="to" name="to" defaultValue={to} />
        </div>
      </FilterBar>

      {rows.length === 0 ? (
        <p className="assets__empty">{ko.disposedEmpty}</p>
      ) : (
        <div className="assets__scroll">
          <table className="disposed__table">
            <thead>
              <tr>
                <th>{ko.colDisposedAt}</th><th>{ko.colNo}</th><th>{ko.colName}</th><th>{ko.colClass}</th>
                {seeSerial && <th>{ko.fieldSerial}</th>}
                <th>{ko.fieldModel}</th><th>{ko.colReason}</th><th>{ko.colActor}</th><th>{ko.colCertificate}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.assetId}-${r.at}`}>
                  <td className="mono">{showDate(r.at)}</td>
                  <td className="assets__no"><Link href={assetHref(locale, r.assetId)}>{r.assetNo}</Link></td>
                  <td>{r.name}</td>
                  <td>{r.classPath}</td>
                  {seeSerial && <td className="mono">{r.serial ?? '—'}</td>}
                  <td>{r.model ?? '—'}</td>
                  <td>{r.reason ?? '—'}</td>
                  <td>{r.actor}</td>
                  <td>{r.certificate ? ko.certificateYes : ko.certificateNo}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pager
        path={`/${locale}/disposed`} range={range} total={total}
        keep={{ from, to, size: sizeKeep }} sizes={ASSET_PAGE_SIZES} size={size} defaultSize={ASSET_PAGE_SIZE}
      />
    </section>
  )
}
