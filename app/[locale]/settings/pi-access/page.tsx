// 개인정보 접속기록(screens "개인정보 접속기록", 03-flows 36, 03-decisions 13-289 · 리뷰 R-243). 기록 묶음의 탭 — 로그인 이력 바로 뒤.
// 로그인 이력 조회 권한으로 연다 — 없으면 탭이 없고 주소로 와도 404(07-permissions). 기록은 core 의 표라 화면도 core 의 창구로 읽는다.
import { requireCtx } from '@/core/auth/require-ctx'
import { orNotFound, uuidOrUndefined } from '@/core/http/page-guard'
import { queryText } from '@/core/domain/multi-filter'
import { listPiAccess } from '@/core/app/record/pi-access'
import { common } from '@/core/locales/ko'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { FilterBar, PeriodError } from '@/core/ui/filter-bar'
import { DateInput } from '@/core/ui/date-input'
import { showDate } from '@/core/ui/date'
import { CHANGE_PERIODS, changePeriod, periodProblem, pressedChangePeriods } from '@/core/domain/day'
import { PeriodButtons } from '@/core/ui/period-buttons'
import { ListEmpty } from '@/core/ui/list-empty'

const t = common.piAccess

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: t.title }

export default async function PiAccessPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ from?: string; to?: string; actor?: string }>
}) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const raw = await props.searchParams
  // 글자 조건은 공용 함수로 읽는다 — 같은 이름이 여럿이면 첫 값, 널 문자 제거(13-425 ④ · 리뷰 R-382)
  const q = { ...raw, actor: queryText(raw.actor) }
  // 기간이 거꾸로면 목록을 읽지 않고 날짜 칸 아래에 알린다 — 변경 이력과 같은 규칙(13-229)
  const reversed = periodProblem({ from: q.from, to: q.to }) === 'reversed'
  const actorId = uuidOrUndefined(q.actor) ?? (typeof q.actor === 'string' && q.actor.length <= 64 ? q.actor : undefined)
  const list = await orNotFound(listPiAccess(ctx, reversed ? { actorId } : { from: q.from, to: q.to, actorId }))
  // 고른 접속자가 목록에 없으면(모르는 값) 무시한 것으로 그린다
  const actor = list.actors.some((a) => a.id === actorId) ? actorId : undefined
  const rows = reversed ? [] : list.rows

  const base = `/${locale}/settings/pi-access`
  const now = new Date()
  const pressed = pressedChangePeriods({ from: q.from, to: q.to }, now)
  const periodButtons = CHANGE_PERIODS.map((k) => ({
    key: k, label: common.changePeriods[k], ...changePeriod(k, now), pressed: pressed.includes(k),
  }))
  const filtered = Boolean(q.from || q.to || actor)

  return (
    <section className="pi-access">
      {/* 묶음 메뉴의 탭 줄 — 목록은 core 가 번호대로 모은다(rulebook 04-ui "묶음 메뉴") */}
      <Tabs items={tabsOf(ctx, '/settings/pi-access')} current="/settings/pi-access" locale={locale} />
      {/* 머리 — 제목만. 설명 문장 · 내보내기 버튼 없음(screens "개인정보 접속기록", design-system v3.9) */}
      <PageHead title={t.title} />

      {/* 필터 — 기간 버튼(13-232)과 접속자 선택 칸만(03-flows 36 "목록") */}
      <FilterBar label={common.periodFilterLabel} picked={[q.from, q.to, actor].filter(Boolean).length}>
        <div>
          <label htmlFor="from">{common.dateFrom}</label>
          <DateInput key={`from-${q.from ?? ''}`} id="from" name="from" defaultValue={q.from ?? ''} aria-describedby={reversed ? 'period-err' : undefined} />
        </div>
        <div>
          <label htmlFor="to">{common.dateTo}</label>
          <DateInput key={`to-${q.to ?? ''}`} id="to" name="to" defaultValue={q.to ?? ''} invalid={reversed} aria-describedby={reversed ? 'period-err' : undefined} />
        </div>
        <div>
          <label htmlFor="actor">{t.actorFilter}</label>
          <select key={`actor-${actor ?? ''}`} id="actor" name="actor" defaultValue={actor ?? ''}>
            <option value="">{t.actorAll}</option>
            {list.actors.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </div>
        {reversed && <PeriodError id="period-err" problem="reversed" />}
        <PeriodButtons path={base} label={common.changePeriodsLabel} items={periodButtons} />
      </FilterBar>

      {reversed ? null : rows.length === 0 ? (
        <ListEmpty className="pi-access__empty" resetHref={base} filtered={filtered} empty={t.empty} />
      ) : (
        // 좁은 화면에서는 이 칸 안에서만 가로로 민다 — 키보드로도 밀 수 있게 초점을 받고 이름을 단다(변경 이력과 같다)
        <div className="pi-access__scroll" role="region" aria-label={t.tableLabel} tabIndex={0}>
          <table className="pi-access__table">
            <thead>
              <tr>
                <th>{t.columns.at}</th><th>{t.columns.actor}</th><th>{t.columns.target}</th><th>{t.columns.action}</th><th>{t.columns.reason}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="tnum">{showDate(r.at, { time: true })}</td>
                  <td>{r.actor}</td>
                  <td>{r.target}</td>
                  {/* 행위 — "내보내기" 만 무채색 태그(screens "개인정보 접속기록") */}
                  <td>{r.action === 'EXPORT' ? <span className="tag">{t.kind.EXPORT}</span> : t.kind.PEOPLE_LIST}</td>
                  <td>{r.reason ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
