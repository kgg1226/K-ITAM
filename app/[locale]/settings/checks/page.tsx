// 정기 점검(screens "정기 점검", 03-flows 26, 03-decisions 13-249, 리뷰 R-188, 기준 그림 `docs/design/mockup/periodic-checks-1216/`).
// 기록 묶음의 탭이다. 업무마다 오늘의 줄 하나 — 업무 · 대상 기간 · 상태 · 줄 끝(앱 안 업무의 링크 · "완료 기록").
// 화면 글은 13-247 — 머리 설명 · 업무 설명 문장을 두지 않는다. 볼 줄이 없으면 404(`listPeriodicChecks`).
import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { orNotFound } from '@/core/http/page-guard'
import { listPeriodicChecks, type PeriodicCheckRowDto } from '@/core/app/record/periodic-check'
import { myAccount } from '@/core/app/account/names'
import { CHECK_CYCLES, type CheckTask } from '@/core/domain/periodic-check'
import { kstToday } from '@/core/domain/day'
import { common } from '@/core/locales/ko'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { CheckRecord } from '@/core/ui/check-dialog'
import { showDate } from '@/core/ui/date'
import { assetListHref } from '@/core/ui/links'

const t = common.checks

/** 앱 안 업무의 줄 끝 링크(screens "정기 점검" 업무(고정)) — 그 화면을 볼 수 있는 사람만 이 줄을 본다(같은 권한) */
const LINK: Partial<Record<CheckTask, string>> = {
  LOG_REVIEW: '/settings/login-log',
  MONTHLY_EXPORT: '/exports',
  ASSET_AUDIT: '/audit',
  PERMISSION_REVIEW: '/admin/log',
  NETWORK_MAP_REVIEW: '/network-map',
}

/** 보조저장매체 실태 점검(13-255) — 보조저장매체 표시 분류로 거른 자산 목록(관리대장) */
const hrefOf = (locale: string, task: CheckTask): string | null =>
  task === 'REMOVABLE_MEDIA_REVIEW' ? assetListHref(locale, { media: '1' })
    : task === 'CARRY_REVIEW' ? assetListHref(locale, { carry: '1' })
    : LINK[task] ? `/${locale}${LINK[task]}` : null

function State({ r }: { r: PeriodicCheckRowDto }) {
  if (r.done) return <>{t.done(showDate(r.done.day), r.done.checker)}</>
  if (r.overdue) return <span className="checks__overdue">{t.overdue(showDate(r.deadline))}</span>
  return <>{common.reviewPending}</>
}

export default async function PeriodicChecksPage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const [{ rows }, me] = await Promise.all([orNotFound(listPeriodicChecks(ctx)), myAccount(ctx.userId)])
  const today = kstToday()
  const groups = CHECK_CYCLES.map((c) => ({ cycle: c, rows: rows.filter((r) => r.cycle === c) })).filter((g) => g.rows.length > 0)

  return (
    <section className="checks">
      {/* 묶음 메뉴의 탭 줄 — 목록은 core 가 번호대로 모은다(rulebook 04-ui "묶음 메뉴") */}
      <Tabs items={tabsOf(ctx, '/settings/checks')} current="/settings/checks" locale={locale} />
      <PageHead title={t.title} />
      <table className="checks__table">
        <thead>
          <tr>
            <th scope="col">{t.colTask}</th>
            <th scope="col">{t.colPeriod}</th>
            <th scope="col">{t.colState}</th>
            <th scope="col"><span className="sr-only">{t.colAction}</span></th>
          </tr>
        </thead>
        {groups.map((g) => (
          <tbody key={g.cycle}>
            <tr className="checks__group"><th scope="colgroup" colSpan={4}>{t.cycle[g.cycle]}</th></tr>
            {g.rows.map((r) => {
              const name = t.task[r.task]
              const link = hrefOf(locale, r.task)
              return (
                <tr key={r.task} className="checks__row" data-task={r.task}>
                  <th scope="row" className="checks__task">{name}</th>
                  <td className="checks__period num">{r.periodLabel}</td>
                  <td className="checks__state"><State r={r} /></td>
                  <td className="checks__act">
                    {link && (
                      <Link href={link} className="checks__link">{t.link[r.task as keyof typeof t.link]} →</Link>
                    )}
                    {!r.done && (
                      <CheckRecord
                        label={t.open} buttonClass="btn btn--sm checks__open"
                        title={t.dialogTitle(name, r.periodLabel)} today={today} me={me?.name || '—'}
                        url={r.task === 'LOG_REVIEW' ? '/api/ip-guard/log-review' : '/api/settings/checks'}
                        body={r.task === 'LOG_REVIEW' ? undefined : { task: r.task, period: r.period }}
                      />
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        ))}
      </table>
    </section>
  )
}
