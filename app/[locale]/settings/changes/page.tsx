import { Fragment } from 'react'
import Link from 'next/link'
import { PersonSub } from '@/core/ui/person-sub'
// 변경 이력. 목록은 최소 정보만 내려보내고, 상세는 고른 한 건만 더 읽는다.
// 자바스크립트를 쓰지 않는다 — 펼치기도 링크로 처리한다.
import { requireCtx } from '@/core/auth/require-ctx'
import { canExport, canOpenChangeTarget } from '@/core/domain/auth/policy'
import { exportChangesHref } from '@/core/ui/export-pick'
import { orNotFound, uuidOrUndefined } from '@/core/http/page-guard'
import { changeTargetHref, personHref } from '@/core/ui/links'
import { countChanges, countChangesByEntity, getChange, listChanges, type ChangeRowDto } from '@/core/app/record/change-log'
import { changesText as w, common } from '@/core/locales/ko'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { StatusFilter } from '@/core/ui/status-filter'
import { appendKeep, filterSentence, pickMany, type QueryValue } from '@/core/domain/multi-filter'
import { changeTarget } from '@/core/domain/change-target'
import { periodDeadline, periodLabel, periodStartDay } from '@/core/domain/periodic-check'
import {
  CHANGE_ENUM_WORDS, CHANGE_ENTITY_WORDS, changeEntityChoices, changeEntityWord, changeTypeDetail, changeTypeWord,
} from '@/core/domain/change-words'
import { WorkLegend, WorkTag } from '@/core/ui/work-tag'
import { FilterBar, PeriodError } from '@/core/ui/filter-bar'
import { DateInput } from '@/core/ui/date-input'
import { showDate } from '@/core/ui/date'
import { CHANGE_PERIODS, changePeriod, periodProblem, pressedChangePeriods } from '@/core/domain/day'
import { PeriodButtons } from '@/core/ui/period-buttons'
import { Icon } from '@/core/ui/nav-icon'
import type { ChangeSummary } from '@/core/domain/change-diff'
import type { DeployMark } from '@/core/domain/deploy-record'
import { ListEmpty } from '@/core/ui/list-empty'
import { withPersonSub } from '@/core/domain/person-sub'
import { foldCollectRows } from '@/core/domain/change-fold'
import { changeWorkOf, rangeWords, workSentence } from '@/core/domain/segregation'
import { WorkCondition } from '@/core/ui/work-condition'

// 영문 이벤트 코드는 화면에 보이지 않는다 — 작업명 · 대상 종류의 말은 06-glossary "변경 이력의 작업명" 한 곳(step-U U-12g,
// tests/arch/change-words.test.ts). 대상 종류 버튼은 그 표의 종류 중 지금 기간으로 기록이 있는 것만 · 많은 순(리뷰 59,
// `changeEntityChoices`). 고를 수 있는 값은 표의 종류 전부다 — 고른 종류는 0건이어도 버튼이 남는다.
const ENTITY_KINDS = Object.keys(CHANGE_ENTITY_WORDS)

const SITE_KINDS = Object.keys(CHANGE_ENUM_WORDS.SiteWorkKind ?? {})

/** 주소의 작업 기록 조건(`siteKind` · `quarter`) — 모르는 값은 무시한다. 둘 다 없으면 null */
function siteConditionOf(kind: string | undefined, quarter: string | undefined) {
  const k = kind && SITE_KINDS.includes(kind) ? kind : undefined
  const qtr = quarter && /^\d{4}-Q[1-4]$/.test(quarter) ? quarter : undefined
  if (!k && !qtr) return null
  return {
    filter: { kind: k, ...(qtr ? { from: periodStartDay('QUARTERLY', qtr), to: periodDeadline('QUARTERLY', qtr) } : {}) },
    keep: { ...(k ? { siteKind: k } : {}), ...(qtr ? { quarter: qtr } : {}) },
    words: [
      ...(k ? [`${common.siteWorkKindLabel}: ${CHANGE_ENUM_WORDS.SiteWorkKind![k]}`] : []),
      ...(qtr ? [common.siteWorkQuarter(periodLabel(qtr))] : []),
    ],
  }
}

/** 변경 내용 한 줄 — 고친 기록은 변경 전 값을 긋는다(정본 Ex10). 만들기 · 지우기는 글자 그대로 */
function SummaryText({ s }: { s: ChangeSummary | null }) {
  if (!s) return <>—</>
  if (s.kind === 'text') return <>{s.text}</>
  return (
    <>
      {s.label}{' '}
      {s.before === '—' ? s.before : <s>{s.before}</s>}
      {' → '}{s.after}
      {s.more > 0 ? w.more(s.more) : ''}
    </>
  )
}

/** 변경 내용 한 줄의 글자 — 말줄임한 칸의 `title`(리뷰 R-66 나). `SummaryText` 가 보이는 글과 같다 */
function summaryPlain(s: ChangeSummary | null): string {
  if (!s) return '—'
  if (s.kind === 'text') return s.text
  return `${s.label} ${s.before} → ${s.after}${s.more > 0 ? w.more(s.more) : ''}`
}

/**
 * 말줄임하는 세 칸(수행자 · 대상 · 변경 내용)의 전체 글 — 보이는 글과 같은 `title`(리뷰 R-66 나, R-63 라 · R-65 마와 같은 규칙).
 * 글은 잘리지 않고 DOM 에 그대로라 화면 읽기 · 찾기 · 복사는 전체를 본다. `title` 은 마우스로 보는 사람의 몫이다
 */
function rowTitles(r: ChangeRowDto): { actor: string; target: string; summary: string } {
  const what = changeTypeDetail(r.type)
  if (r.deploy) {
    return {
      actor: r.actor,
      target: [changeEntityWord(r.entity), r.label ?? ''].filter(Boolean).join(' · '),
      summary: deployPlain(r.deploy),
    }
  }
  return {
    actor: [withPersonSub(r.actor, r.actorSub), r.byManager ? w.byManager : '', r.path ?? ''].filter(Boolean).join(' · '),
    target: [changeEntityWord(r.entity), r.label ? withPersonSub(r.label, r.targetSub) : ''].filter(Boolean).join(' · '),
    summary: [what, r.summary || !what ? summaryPlain(r.summary) : ''].filter(Boolean).join(' · '),
  }
}

/** 운영 배포 줄의 변경 내용 글자 — "PR #n · 성공", PR 이 없으면 결과만, 복귀면 끝에 "이전 판으로 복귀"(screens "변경 이력" 운영 배포 줄) */
function deployPlain(d: DeployMark): string {
  return [d.pr ? `PR #${d.pr}` : '', d.ok ? w.deployOk : w.deployFail, d.restored ? w.deployRestored : ''].filter(Boolean).join(' · ')
}

/**
 * 운영 배포 줄의 변경 내용(13-304, 디자인 합의 change-control-survey 6절) — 성공은 무채색, 실패는 붉은 글자,
 * 이전 판으로 자동 복귀는 주황 태그. 색만으로 뜻을 전하지 않는다 — 글자 "실패" · 태그 글이 같은 뜻이다(design-system 13-222 ⑩)
 */
function DeployLine({ d }: { d: DeployMark }) {
  return (
    <>
      {d.pr ? `PR #${d.pr} · ` : ''}
      {d.ok ? w.deployOk : <span className="changes__deploy-fail">{w.deployFail}</span>}
      {d.restored && <span className="tag tag--caution">{w.deployRestored}</span>}
    </>
  )
}

/**
 * 변경 이력 행의 대상 이름 — 상세가 있고 지워지지 않은 대상이며 그 상세를 열 권한이 있으면 링크(13-404 ④ · 리뷰 R-357).
 * 권한이 없으면 글자로 둔다 — 링크를 누르면 404 가 된다
 */
function TargetName({ locale, row, open }: { locale: string; row: Pick<ChangeRowDto, 'entity' | 'label' | 'targetId' | 'targetSub'>; open: boolean }) {
  const go = row.targetId && open ? changeTargetHref(locale, row.entity, row.targetId) : null
  return (
    <>
      {go ? <Link href={go}>{row.label}</Link> : row.label}
      {/* 대상이 사람이고 같은 이름일 때만 지금의 "조직 · 직책"(리뷰 R-57) — 이름은 그때 적은 글 그대로 */}
      {row.targetSub && <PersonSub {...row.targetSub} locale={locale} />}
    </>
  )
}

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: w.title }

export default async function ChangesPage(props: {
  params: Promise<{ locale: string }>
  /**
   * 대상 종류는 여럿 고른다(R-36) — `entity=a&entity=b`. 한 기록은 대상 종류가 하나라 늘 OR.
   * `entity=person&id=` 는 대상 하나만(03-decisions 13-24 — 임직원 상세 "변경 이력 보기")
   */
  searchParams: Promise<{ entity?: QueryValue; id?: QueryValue; from?: string; to?: string; detail?: string; work?: QueryValue; siteKind?: string; quarter?: string }>
}) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const q = await props.searchParams

  // 대상 하나만 거르기(13-24) — 종류가 하나 · id 가 uuid 일 때만. 아니면 무시하고 아래 버튼 거르기로
  const target = changeTarget(q.entity, q.id)
  // 버튼이 된 대상 종류만 받는다 — 모르는 값은 무시한다(R-36)
  const entities = target ? [target.entity] : pickMany(q.entity, ENTITY_KINDS)
  // 기간이 거꾸로면 목록을 조회하지 않고 날짜 칸 아래에 알린다(03-decisions 13-229, 리뷰 R-132) — 내보내기와 같은 규칙 하나.
  // 대상 종류 버튼의 건수는 그 기간을 빼고 센다 — 거꾸로인 기간으로 세면 "전체 0" 으로 줄어 버튼이 사라진다
  const reversed = periodProblem({ from: q.from, to: q.to }) === 'reversed'
  const period = reversed ? {} : { from: q.from, to: q.to }
  // `change_log` 조회 권한이 없으면 404 — service 의 `Forbidden` 을 그대로 두면 500 이다(리뷰 R-65 가)
  // 작업 조건(13-356 · 리뷰 R-270) — 직무 분리 보완 검토 "보기 →" 가 주소에만 건다. 대상 하나만 거른 때는 쓰지 않는다
  const work = target ? null : changeWorkOf(q.work)
  // 작업 기록 조건(03-flows 45 "변경 이력" · R-276) — 보호구역 작업 기록 검토 "보기 →" 가 주소에만 건다. 대상 종류가 작업 기록 하나일 때만
  const site = !target && !work && entities.length === 1 && entities[0] === 'site_work' ? siteConditionOf(q.siteKind, q.quarter) : null
  const [rows, counts, workCount] = await orNotFound(Promise.all([
    reversed ? Promise.resolve([] as ChangeRowDto[]) : listChanges(ctx, { entity: entities, entityId: target?.entityId, ...period, ...(work ? { work } : {}), ...(site ? { site: site.filter } : {}) }),
    // 버튼 건수 — 버튼이 들고 가는 작업 조건을 걸고 센다(13-439 · 리뷰 R-400). 작업 기록 조건은 작업 기록 버튼의 수에만 건다(아래)
    countChangesByEntity(ctx, { ...period, ...(work ? { work } : {}) }),
    work && !reversed ? countChanges(ctx, { entity: entities, ...period, work })
      : site && !reversed ? countChanges(ctx, { entity: entities, ...period, site: site.filter }) : Promise.resolve(0),
  ]))
  // 작업 기록 조건은 대상 종류가 작업 기록 하나일 때만 유효하다 — 다른 종류 · 전체 버튼은 조건을 해제하므로 작업 기록 버튼의 수만 그 조건으로 센다
  if (site && !reversed) counts.byEntity.site_work = workCount
  // 펼칠 한 건 — uuid 가 아니면 없는 것으로 본다(Prisma 까지 내려가면 500)
  const detailId = uuidOrUndefined(q.detail)
  const detail = detailId ? await getChange(ctx, detailId) : null

  // 목록 · 건수 · 내보내기 · 펼치기가 같은 조건을 든다(04-ui "같은 조건 · 같은 권한")
  const keep = { entity: entities, id: target?.entityId, from: q.from, to: q.to, ...(work ? { work } : {}), ...(site ? site.keep : {}) }
  const qs = appendKeep(new URLSearchParams(), keep)
  // 결과 문장(13-7) — 건수는 버튼과 같은 조건으로 센 수의 합(목록은 최근 100건까지만 그린다)
  const sentence = filterSentence([
    { subject: w.entitySubject, labels: entities.map(changeEntityWord), op: 'or' },
  ], entities.reduce((n, e) => n + (counts.byEntity[e] ?? 0), 0))
  const base = `/${locale}/settings/changes`
  // 기간 버튼 넷(03-decisions 13-232, R-139) — 내보내기와 같은 계산(`quickPeriod`). 지금 두 날짜 칸과 같은 버튼이 선택 상태다
  const now = new Date()
  const pressed = pressedChangePeriods({ from: q.from, to: q.to }, now)
  const periodButtons = CHANGE_PERIODS.map((k) => ({
    key: k, label: common.changePeriods[k], ...changePeriod(k, now), pressed: pressed.includes(k),
  }))

  const renderRow = (r: ChangeRowDto) => {
    const open = detail?.id === r.id
    const t = rowTitles(r)
    return (
      <Fragment key={r.id}>
        <tr key={r.id} className={open ? 'is-open' : undefined}>
          <td className="changes__num">{showDate(r.at, { time: true })}</td>
          <td title={t.actor}>
            {/* 수행자 이름 → 임직원 상세(이어진 사람이 있을 때, 03-decisions 13-51) */}
            {r.actorPersonId ? <Link href={personHref(locale, r.actorPersonId)}>{r.actor}</Link> : r.actor}
            {/* 같은 이름일 때만 "조직 · 직책"(13-135 · R-54) — 서버가 판정해 실었다 */}
            {r.actorSub && <PersonSub {...r.actorSub} locale={locale} />}
            {/* 관리 책임자 자격으로 한 일 — 꼬리표와 경로(03-flows 21 "기록", 단계 U-5) */}
            {r.byManager && <span className="tag tag--quiet">{w.byManager}</span>}
            {r.path && <small className="changes__path">{r.path}</small>}
          </td>
          {/* 작업명 꼬리표 — 열 가지 · 묶음 색(06-glossary, 13-70 · 13-100). 영문 코드는 CSV 에만 */}
          <td><WorkTag work={changeTypeWord(r.type)} className="changes__work" /></td>
          <td title={t.target}>
            <span className="changes__kind">{changeEntityWord(r.entity)}</span>
            {/* 운영 배포 줄은 "K-ITAM · 커밋 7자" 를 고정폭으로(13-304 디자인 합의) */}
            {/* 대상 → 그 상세(step-U 연결 이동 표). 상세가 없는 종류 · 지워진 대상은 글자 */}
            {r.label ? (r.deploy
              ? <> · <span className="changes__commit">{r.label}</span></>
              : <> · <TargetName locale={locale} row={r} open={canOpenChangeTarget(ctx, r.entity)} /></>) : null}
          </td>
          {/* 변경 내용 한 줄 — core 가 전 · 후를 견줘 만든다(03-decisions 13-25) */}
          {/* 이벤트의 고유한 말(해지 · 퇴사 처리 …)을 맨 앞에 — 작업명이 열 가지로 모인 만큼 무엇을 했는지 여기서 가른다(13-100) */}
          <td className="changes__summary" title={t.summary}>
            {r.deploy ? <DeployLine d={r.deploy} /> : (
              <>
                {changeTypeDetail(r.type) && <strong className="changes__what">{changeTypeDetail(r.type)}</strong>}
                {changeTypeDetail(r.type) && r.summary && ' · '}
                {(r.summary || !changeTypeDetail(r.type)) && <SummaryText s={r.summary} />}
              </>
            )}
          </td>
          <td className="changes__actions">
            {/* 정본 Ex10 의 줄 끝 ▸ · ▾ — 주소를 바꾸는 링크라 상태는 이름("상세" · "접기")으로 알린다 */}
            {r.hasDetail && (
              <a
                className="changes__toggle"
                href={open ? `${base}?${qs}` : `${base}?${qs}${qs.size ? '&' : ''}detail=${r.id}`}
                aria-label={open ? w.close : w.open}
              >
                <Icon name="chevron" size={16} />
              </a>
            )}
          </td>
        </tr>
        {open && detail && (
          <tr key={`${r.id}-d`} className="changes__detail">
            <td colSpan={6}>
              <h2 className="changes__detail-title">{w.detailTitle}</h2>
              {detail.items.length === 0 ? (
                <p className="changes__empty">{w.detailNone}</p>
              ) : (
                <table className="changes__items">
                  <thead>
                    <tr><th scope="col">{w.colItem}</th><th scope="col">{w.colBefore}</th><th scope="col">{w.colAfter}</th></tr>
                  </thead>
                  <tbody>
                    {detail.items.map((it) => (
                      <tr key={it.key}>
                        <th scope="row">{it.label}</th>
                        <td>{it.before}</td>
                        <td>{it.after}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </td>
          </tr>
        )}
      </Fragment>
    )
  }

  return (
    <section className="changes">
      {/* 묶음 메뉴의 탭 줄 — 목록은 core 가 번호대로 모은다(rulebook 04-ui "묶음 메뉴", 리뷰 R-50) */}
      <Tabs items={tabsOf(ctx, '/settings/changes')} current="/settings/changes" locale={locale} />
      <PageHead
        title={w.title}
        // 이 화면은 자산 밖의 변경만 보인다 — 자산 이력은 자산 상세에 남는다(03-decisions 13-238 ②, R-173)
        desc={w.desc}
        // 정본 Ex10 의 "이 조건으로 내보내기" — 같은 거르기를 들고 내보내기 화면으로 간다(03-decisions 13-32). 바로 받는 길은 없다 —
        // 내려받기 · 가림 · 생성 기록은 그 화면 한 곳이다. 만들 권한(`export` 수정)이 없으면 그리지 않는다
        primary={canExport(ctx)
          ? <a className="btn" href={exportChangesHref(locale, { entity: entities, id: target?.entityId, from: q.from, to: q.to })}>{w.exportHere}</a>
          : undefined}
      />

      {/* 대상 하나만 거른 때는 종류 버튼 대신 안내와 "모두 보기"(13-24) — 종류가 이미 정해졌다 */}
      {target && (
        <p className="changes__target">
          {w.targetOnly(target.label)}{' '}
          <a href={`${base}${q.from || q.to ? `?${appendKeep(new URLSearchParams(), { from: q.from, to: q.to })}` : ''}`}>{w.showAll}</a>
        </p>
      )}
      {/*
        필터 줄(13-118) — 대상 종류는 건수가 붙은 필터 버튼, 누르면 곧바로 거른다(03-decisions S-1 · 13-5). 여럿 고르고 OR 로 잠근다(13-7).
        기간은 즉시 반영 폼 — 720px 아래에서는 "거르기 n" 으로 접는다
      */}
      <FilterBar
        label={common.periodFilterLabel}
        buttons={!target && (
          <StatusFilter
            path={base} param="entity" selected={entities} label={w.entityFilter}
            // 주소 조건(작업 · 작업 기록)을 들고 간다 — 작업 기록 조건은 다른 종류를 더하면 서버가 해제한다(filter-keep-0101 2절)
            keep={{ from: q.from, to: q.to, ...(work ? { work } : {}), ...(site ? site.keep : {}) }}
            items={[
              { value: null, label: common.filterAll, count: counts.total },
              ...changeEntityChoices(counts.byEntity, entities),
            ]}
          />
        )}
        // 기간을 바꿔도 주소 조건(작업 · 작업 기록)이 풀리지 않게 숨은 칸으로 들고 간다(filter-keep-0101 1 · 2절)
        keep={{ entity: entities, id: target?.entityId, ...(work ? { work } : {}), ...(site ? site.keep : {}) }}
        picked={[q.from, q.to].filter(Boolean).length}
      >
        {/*
          날짜 칸의 `key` 는 주소의 날짜다 — "필터 해제" 같은 같은 화면 링크(클라이언트 이동)로 날짜가 빠지면 칸을 새로 그려 비운다.
          `defaultValue` 만으로는 칸이 처음 값을 들고 있어 빠진 날짜가 칸에 남는다(리뷰 R-88 — 부모가 채움을 `key` 로 알린다)
        */}
        <div>
          <label htmlFor="from">{common.dateFrom}</label>
          <DateInput key={`from-${q.from ?? ''}`} id="from" name="from" defaultValue={q.from ?? ''} aria-describedby={reversed ? 'period-err' : undefined} />
        </div>
        <div>
          <label htmlFor="to">{common.dateTo}</label>
          <DateInput key={`to-${q.to ?? ''}`} id="to" name="to" defaultValue={q.to ?? ''} invalid={reversed} aria-describedby={reversed ? 'period-err' : undefined} />
        </div>
        {/* 기간 역순 안내 — 날짜 칸 바로 아래 한 줄(13-229). 조회 버튼은 잠그지 않는다 */}
        {reversed && <PeriodError id="period-err" problem="reversed" />}
        {/* 기간 버튼 — 날짜 칸 아래, 내보내기와 같은 순서(13-232). 누르면 두 날짜 칸을 채우고(전체 기간은 비움) 곧바로 거른다 */}
        <PeriodButtons path={base} label={common.changePeriodsLabel} items={periodButtons} />
      </FilterBar>

      {/* 주소 조건이 걸리면 그 조건의 결과 문장과 "조건 해제"(13-356 ③) — 조건 해제는 작업 조건만 풀고 대상 종류 · 기간은 그대로 */}
      {work && !reversed ? (() => {
        const range = rangeWords(q.from, q.to)
        const clear = appendKeep(new URLSearchParams(), { entity: entities, from: q.from, to: q.to })
        return <WorkCondition text={workSentence(common.checks.segregation.kind[work]!, range, workCount)} title={range?.title} clearHref={`${base}${clear.size ? `?${clear}` : ''}`} />
      })() : site && !reversed ? (() => {
        // 조건 해제는 작업 기록 조건만 풀고 대상 종류 · 기간은 그대로
        const clear = appendKeep(new URLSearchParams(), { entity: entities, from: q.from, to: q.to })
        return <WorkCondition text={[...site.words, w.count(workCount)].join(' · ')} clearHref={`${base}${clear.size ? `?${clear}` : ''}`} />
      })() : !target && !reversed && sentence && <p className="filter-sentence" aria-label={common.filterOp.sentenceLabel}>{sentence}</p>}

      {/* 작업 색 범례 — 묶음 다섯, 목록과 같은 꼬리표(그림 U6, 13-70) */}
      <WorkLegend />

      {/*
        거른 0건(대상 종류 · 대상 하나 · 기간)은 "조건에 맞는 기록이 없습니다" 와 거르기 풀기(리뷰 R-66 다).
        기간 없이 센 전체가 0 일 때만 기록이 없다는 말 — 건수(counts)는 기간만 걸고 센다
      */}
      {/* 기간이 거꾸로면 표도 빈 목록 안내도 그리지 않는다 — 날짜 칸 아래 한 줄이 이유를 말한다(13-229) */}
      {reversed ? null : rows.length === 0 ? (
        <ListEmpty
          className="changes__empty" resetHref={base}
          filtered={!(counts.total === 0 && !q.from && !q.to)}
          empty={w.empty}
        />
      ) : (
        // 좁은 화면에서는 이 칸 안에서만 가로로 민다 — 키보드로도 밀 수 있게 초점을 받고 이름을 단다(Modern Web Guidance responsive-table)
        <div className="changes__scroll" role="region" aria-label={w.listLabel} tabIndex={0}>
          <table className="changes__table">
            <thead>
              <tr>
                <th>{w.colAt}</th><th>{w.colActor}</th><th>{w.colWork}</th><th>{w.colTarget}</th><th>{w.colSummary}</th>
                <th className="changes__actions"><span className="sr-only">{w.open}</span></th>
              </tr>
            </thead>
            <tbody>
              {foldCollectRows(rows).map((item) => item.kind === 'row' ? renderRow(item.row) : (
                // 자동 수집 할당 · 해제는 한국 날짜 하루에 한 줄(13-349 ⑥) — 펼치면 한 건씩 같은 줄 꼴
                <tr key={`fold-${item.day}`} className="changes__fold">
                  <td className="changes__num">{showDate(item.day)}</td>
                  <td colSpan={5}>
                    <details className="changes__fold-box">
                      <summary>{common.collectFold(item.assigned, item.released, item.joined)}</summary>
                      <table className="changes__table changes__fold-table">
                        <thead className="sr-only">
                          <tr>
                            <th>{w.colAt}</th><th>{w.colActor}</th><th>{w.colWork}</th><th>{w.colTarget}</th><th>{w.colSummary}</th>
                            <th className="changes__actions"><span className="sr-only">{w.open}</span></th>
                          </tr>
                        </thead>
                        <tbody>{item.rows.map(renderRow)}</tbody>
                      </table>
                    </details>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
