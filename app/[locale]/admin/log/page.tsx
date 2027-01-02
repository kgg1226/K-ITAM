// 최고 관리자 설정 › 권한 변경 기록(screens.md, 07-permissions "ISMS-P 관점"). 최고 관리자만.
// "실제 권한 내보내기" 는 권한 검토 증적이다(2.5.5) — "K-ITAM 사용자 · 권한" 만 골라 둔 내보내기 화면을 연다(13-390 ③ · 리뷰 R-329).
import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { canManagePermissions } from '@/core/domain/auth/policy'
import { countPermissionChanges, listPermissionChanges } from '@/core/app/access/admin'
import { isRealDay } from '@/core/domain/day'
import { rangeWords, workSentence } from '@/core/domain/segregation'
import { WorkCondition } from '@/core/ui/work-condition'
import { common } from '@/core/locales/ko'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { showDate } from '@/core/ui/date'
import { exportUsersHref } from '@/core/ui/export-pick'
import Link from 'next/link'
import { adminText as t } from '@/core/locales/ko'

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: t.title }

export default async function AdminLogPage(props: { params: Promise<{ locale: string }>; searchParams: Promise<{ from?: string; to?: string; work?: string }> }) {
  const ctx = await requireCtx()
  if (!canManagePermissions(ctx)) notFound()
  const { locale } = await props.params
  const q = await props.searchParams
  // 주소 조건(13-356 ① · 리뷰 R-270) — 직무 분리 보완 검토 "보기 →" 만 건다. 기간과 사람이 한 변경만, 화면 필터 칸은 없다
  const cond = q.work === 'PERMISSION' && q.from && q.to && isRealDay(q.from) && isRealDay(q.to) && q.from <= q.to
    ? { from: q.from, to: q.to, userOnly: true } : null
  const [rows, condCount] = await Promise.all([listPermissionChanges(ctx, cond ?? {}), cond ? countPermissionChanges(ctx, cond) : Promise.resolve(0)])
  const range = cond ? rangeWords(cond.from, cond.to) : null

  return (
    <section className="admin">
      <PageHead title={t.title} />
      <Tabs items={tabsOf(ctx, '/admin/groups')} current="/admin/log" locale={locale} />

      {cond && (
        <WorkCondition text={workSentence(common.checks.segregation.kind.PERMISSION!, range, condCount)} title={range?.title} clearHref={`/${locale}/admin/log`} />
      )}
      <section className="card admin__log">
        <div className="admin__list-head">
          <h2 title={t.logHelp}>{t.logTitle} <span className="count">{rows.length}</span></h2>
          <Link className="btn btn--sm" href={exportUsersHref(locale)} title={t.exportHelp}>{t.exportCsv}</Link>
        </div>
        {rows.length === 0 ? (
          <p className="empty">{t.logEmpty}</p>
        ) : (
          <div className="table-scroll">
            <table className="admin__table admin__table--log">
              <thead>
                <tr><th>{t.colAt}</th><th>{t.colBy}</th><th>{t.colKind}</th><th>{t.colTarget}</th><th>{t.colReason}</th></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="num nowrap">{showDate(r.at)}</td>
                    <td>{r.by}</td>
                    <td>{r.kind}</td>
                    <td>{r.target}</td>
                    <td>
                      {r.reason}
                      {/* 변경 이력과 같은 "항목 · 변경 전 · 변경 후" 표에 변경된 항목만(13-413 ① · 리뷰 R-367) */}
                      {r.items.length > 0 && (
                        <details className="admin__diff">
                          <summary>{t.showDiff}</summary>
                          <table className="changes__items">
                            <thead>
                              <tr><th scope="col">{t.colItem}</th><th scope="col">{t.colBefore}</th><th scope="col">{t.colAfter}</th></tr>
                            </thead>
                            <tbody>
                              {r.items.map((it) => (
                                <tr key={it.key}>
                                  <th scope="row">{it.label}</th>
                                  <td>{it.before}</td>
                                  <td>{it.after}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </details>
                      )}
                    </td>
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
