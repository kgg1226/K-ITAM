import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { FilterBar, PeriodError } from '@/core/ui/filter-bar'
import { DateInput } from '@/core/ui/date-input'
import { Pager } from '@/core/ui/pager'
import { showDate } from '@/core/ui/date'
import { isRealDay, periodProblem } from '@/core/domain/day'
import { pageParam, sizeParam } from '@/core/domain/page-range'
import { ASSET_PAGE_SIZE, ASSET_PAGE_SIZES, listDisposedAssets } from '../service'
import { ko } from '../locales/ko'
import { assetHref } from '@/core/ui/links'

type Query = { from?: string; to?: string; page?: string; size?: string }

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: ko.disposedTitle }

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
  // 종료일이 시작일보다 앞서면 거르지 않는다(전체 목록) — 칸은 적은 그대로 두고 아래에 이유를 보인다(03-decisions 13-152 ② · 13-425 ②,
  // 리뷰 R-63 마 · R-382). 판정 · 문구는 다른 기간 칸과 같은 함수 하나
  const reversed = periodProblem({ from, to }) === 'reversed'
  const { rows, total, range, size } = await listDisposedAssets(
    ctx, reversed ? {} : { from, to }, pageParam(q.page), sizeParam(q.size, ASSET_PAGE_SIZES, ASSET_PAGE_SIZE),
  )
  const sizeKeep = size !== ASSET_PAGE_SIZE ? String(size) : undefined
  // 시리얼 칸은 숨김이면 오지 않는다 — 첫 줄로 가른다(빈 목록이면 열을 그리지 않으므로 상관없다)
  const seeSerial = rows.length > 0 && 'serial' in rows[0]!

  return (
    // 자산 묶음의 다른 탭 화면과 같은 바깥 틀(`.assets` — 여백 · 최대 폭) — 탭 줄 · 제목 자리가 탭마다 같다(리뷰 R-63 다)
    <section className="assets disposed">
      <Tabs items={tabsOf(ctx, '/disposed')} current="/disposed" locale={locale} />
      <PageHead title={ko.disposedTitle} />

      {/* 필터 줄(13-118) — 고르면 곧바로 거른다, "적용" 없음(S-1). 날짜 칸은 2026/11/25 꼴, Enter 없이 칸을 벗어나면 거른다(screens 폐기 목록,
          리뷰 R-63 마). 720px 아래에서는 "거르기 n" 으로 접는다 */}
      <FilterBar label={ko.disposedTitle} keep={{ size: sizeKeep }} picked={[from, to].filter(Boolean).length}>
        <div>
          <label htmlFor="from">{ko.disposedFrom}</label>
          <DateInput id="from" name="from" defaultValue={from} commitOnLeave aria-describedby={reversed ? 'period-err' : undefined} />
        </div>
        <div>
          <label htmlFor="to">{ko.disposedTo}</label>
          <DateInput id="to" name="to" defaultValue={to} commitOnLeave invalid={reversed} aria-describedby={reversed ? 'period-err' : undefined} />
        </div>
        {reversed && <PeriodError id="period-err" problem="reversed" />}
      </FilterBar>

      {rows.length === 0 ? (
        <p className="assets__empty">{ko.disposedEmpty}</p>
      ) : (
        // 좁은 화면에서만 옆으로 민다 — 키보드로도 밀 수 있게 초점을 받고, 화면 읽기 프로그램에 이름을 준다(Modern Web Guidance responsive-table)
        <div className="assets__scroll" tabIndex={0} role="region" aria-label={ko.disposedTableLabel}>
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
                  <td className="tnum">{showDate(r.at)}</td>
                  <td className="assets__no"><Link href={assetHref(locale, r.assetId)}>{r.assetNo}</Link></td>
                  {/* 말줄임하는 칸은 전체 글을 title 로(리뷰 R-63 라) — 글은 잘리지 않고 DOM 에 그대로라 화면 읽기 · 찾기 · 복사는 전체를 본다 */}
                  <td title={r.name}>{r.name}</td>
                  <td title={r.classPath}>{r.classPath}</td>
                  {seeSerial && <td className="mono" title={r.serial ?? undefined}>{r.serial ?? '—'}</td>}
                  <td title={r.model ?? undefined}>{r.model ?? '—'}</td>
                  <td>{r.reason ?? '—'}</td>
                  <td title={r.actor}>{r.actor}</td>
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
