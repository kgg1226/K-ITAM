import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { canExport, canReadChangeLog } from '@/core/domain/auth/policy'
import { fileSize } from '@/core/domain/file-size'
import { orNotFound } from '@/core/http/page-guard'
import { showDate } from '@/core/ui/date'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { EXPORT_ASSETS_QUERY, EXPORT_CHANGES_QUERY, EXPORT_LOGINS_QUERY, EXPORT_PICK_QUERY, EXPORT_USERS_QUERY } from '@/core/ui/export-pick'
import { isRealDay, kstPeriod } from '@/core/domain/day'
import { isFeatureOn } from '@/core/domain/features'
import type { QueryValue } from '@/core/domain/multi-filter'
import { changesFilterOf, changesFilterText } from '../rules'
import type { ChangesPresetDto, LoginsPresetDto } from '../dto'
import { getAssetsPreset, getInstantExport, listExports } from '../service'
import { ko } from '../locales/ko'
import { ManualExport } from './export-actions'
import { MonthlyRange } from './monthly-range'
import { InstantExport } from './instant-export'

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: ko.exportTitle }

/**
 * 내보내기 — 즉시 내보내기와 월별 묶음을 한 화면에(03-decisions ⑩ S-11 · 11-2 · 13-12, 정본 Ex13 · screens "내보내기").
 * 화면은 `export` 조회로 열고, 새 내보내기 · 고른 달 묶음 생성은 `export` 수정이 있을 때만 그린다(05-questions U3-9).
 * 변경 이력 화면의 "이 조건으로 내보내기" 로 오면(`target=changes`) 그 거르기와 기간을 들고 연다(13-32) — 주소의 값은 화면의 목록과
 * 같은 판정으로 다시 거른다(모르는 대상 종류 · 모양이 틀린 id · 없는 날은 버린다). 로그인 이력 화면의 "내보내기" 로 오면(`target=logins`)
 * 로그인 이력만 골라 두고 그 기간(최근 7일)을 담는다(13-39). 자산 목록 화면의 "이 조건으로 내보내기 →" 로 오면(`target=assets`) 그 화면의
 * 거르기를 자산 목록 화면과 같은 함수로 다시 걸러 "자산 목록 — 거른 조건(…) n대" 로 연다(13-183) — 모르는 이름 · 받지 않는 값은 버린다.
 */
export default async function ExportsPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ from?: string; target?: string; entity?: QueryValue; id?: QueryValue; start?: string; end?: string } & Record<string, QueryValue>>
}) {
  const ctx = await requireCtx()
  const monthly = isFeatureOn(ctx.features, 'monthly-export')
  const [{ rows, missing, range }, instant, q, { locale }] = await Promise.all([
    monthly ? orNotFound(listExports(ctx)) : { rows: [], missing: [], range: { periods: [], years: [] } }, orNotFound(getInstantExport(ctx)), props.searchParams, props.params,
  ])
  const fileWord = (name: string) => name.replace(/\.(csv|txt)$/, '')
  const day = (v: string | undefined) => (v && isRealDay(v) ? v : null)
  const filter = q.target === EXPORT_CHANGES_QUERY.target ? changesFilterOf(q.entity, q.id) : null
  const changesPreset: ChangesPresetDto | null = q.target === EXPORT_CHANGES_QUERY.target
    ? {
      entity: filter?.entity ?? [], entityId: filter?.target?.entityId ?? null,
      text: filter ? changesFilterText(filter) : null, from: day(q.start), to: day(q.end),
    }
    : null
  const loginsPreset: LoginsPresetDto | null = q.target === EXPORT_LOGINS_QUERY.target ? { from: day(q.start), to: day(q.end) } : null
  // 권한 변경 기록 · 정기 점검의 권한 검토에서 왔으면 "K-ITAM 사용자 · 권한" 만(13-390 ③ · 리뷰 R-329)
  const usersOnly = q.target === EXPORT_USERS_QUERY.target
  // 자산 목록의 거르기(13-183) — 새 내보내기를 그릴 때만 읽는다
  const assetsPreset = q.target === EXPORT_ASSETS_QUERY.target && instant.canGenerate ? await getAssetsPreset(ctx, q) : null

  return (
    <section className="exports">
      {/* 묶음 메뉴의 탭 줄 — 목록은 core 가 번호대로 모은다(rulebook 04-ui "묶음 메뉴", 리뷰 R-50) */}
      <Tabs items={tabsOf(ctx, '/exports')} current="/exports" locale={locale} />
      <PageHead title={ko.exportTitle} />

      {instant.canGenerate && (
        <InstantExport
          targets={instant.targets} period={instant.period} changesPreset={changesPreset} loginsPreset={loginsPreset}
          assetsPreset={assetsPreset} usersOnly={usersOnly}
          fromPick={q.from === EXPORT_PICK_QUERY.from}
        />
      )}

      {/* 구획 순서 — 새 내보내기 → 월별 묶음 → 최근 내보낸 기록(13-390 ②) */}
      {/* 월간 묶음 — "월간 내보내기" 기능이 꺼져 있으면 구획째 없다(03-flows 37). 즉시 내보내기는 기본 기능이라 남는다 */}
      {monthly && (
      <section className="card exports__monthly" aria-labelledby="exports-monthly">
        <div className="exports__monthly-head">
          {/* 안내는 제목의 title 하나(screens/evidence "월별 묶음") — 표 아래 보관 안내 문장은 두지 않는다 */}
          <h2 id="exports-monthly" title={ko.monthlyHelp}>{ko.monthlyTitle}</h2>
          <div className="exports__monthly-actions">
            {/* 기간 다운로드(13-390 ②) — 받을 수 있는 묶음이 하나도 없으면 줄째 없다 */}
            {range.years.length > 0 && <MonthlyRange periods={range.periods} years={range.years} max={kstPeriod()} />}
            {/* 수동 생성은 export 수정 — 목록만 보는 사람(조회)에게는 그리지 않는다(05-questions U3-9) */}
            {canExport(ctx) && (missing.length > 0
              ? <ManualExport periods={missing} />
              : <p className="form-help">{ko.monthlyNoneMissing}</p>)}
          </div>
        </div>
        {rows.length === 0 ? <p className="empty">{ko.exportEmpty}</p> : (
          <div className="table-scroll">
            <table className="exports__table">
              <thead>
                <tr>
                  <th>{ko.exportColPeriod}</th><th>{ko.monthlyColMade}</th><th>{ko.monthlyColFiles}</th>
                  <th>{ko.monthlyColCheck}</th><th><span className="sr-only">{ko.actions}</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="num">{showDate(r.period)}</td>
                    <td>
                      <span className="num">{showDate(r.generatedAt)}</span>{' '}
                      <span className="tag">{ko.exportOrigin[r.origin]}</span>
                    </td>
                    <td>
                      <span title={r.files.map((f) => ko.exportFileRows(f.name, f.rows)).join('\n')}>
                        {ko.monthlyFiles(r.files.map((f) => fileWord(f.name)))}
                      </span>
                    </td>
                    <td><span className="mono">{r.sha256Short}</span> · <span className="tnum">{fileSize(r.size)}</span></td>
                    <td>
                      {r.canDownload && (
                        // 늘 파일로 저장된다 — 응답이 attachment 다(core/http/download.ts)
                        <a className="btn btn--sm" href={`/api/exports/${r.id}`} download>{ko.exportDownload}</a>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      )}
      <section className="card exports__recent" aria-labelledby="exports-recent">
        {/* 최근 5행 — 전체는 변경 이력(대상 종류 즉시 내보내기 · 월간 내보내기)에서. 변경 이력을 볼 수 없으면 링크가 없다(13-390 ②) */}
        <div className="exports__recent-head">
          <h2 id="exports-recent">{ko.recordsTitle}</h2>
          {canReadChangeLog(ctx) && (
            <Link className="exports__recent-all" href={`/${locale}/settings/changes?entity=instant_export&entity=export_snapshot`}>
              {ko.recordsAll}
            </Link>
          )}
        </div>
        {instant.recent.length === 0 ? <p className="empty">{ko.recordsEmpty}</p> : (
          <div className="table-scroll">
            <table className="exports__table">
              <thead>
                <tr><th>{ko.recordsAt}</th><th>{ko.recordsActor}</th><th>{ko.recordsContent}</th><th>{ko.recordsRows}</th></tr>
              </thead>
              <tbody>
                {instant.recent.map((r) => (
                  <tr key={r.id}>
                    <td className="num">{showDate(r.at)}</td>
                    <td>{r.actor}</td>
                    <td>{r.content}</td>
                    <td className="num">{ko.recordsRowsValue(r.rows)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

    </section>
  )
}
