import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { StatusFilter } from '@/core/ui/status-filter'
import { FilterBar } from '@/core/ui/filter-bar'
import { CheckMenu } from '@/core/ui/check-menu'
import { appendKeep, filterSentence, listOf, pickMany, pickOp, queryText, type QueryValue } from '@/core/domain/multi-filter'
import { uuidOrUndefined } from '@/core/http/page-guard'
import { canManageAccount, canReadAllAccounts } from '@/core/domain/auth/policy'
import { PersonPick } from '@/core/ui/person-pick'
import { PICK_ASSIGNABLE, listPeopleByIds } from '@/modules/directory/reads'
import { countAccountsByView, getAssignChoices, listAccounts, listSeatChecks, listSoftware, type AccountFilter } from '../service'
import type { AccountStatus } from '../dto'
import { ko } from '../locales/ko'
import { AccountRows } from './account-rows'
import { AssignNew } from './assign-new'
import { accountListHref } from '@/core/ui/links'
import { ListEmpty } from '@/core/ui/list-empty'
import { Pager } from '@/core/ui/pager'
import { LIST_PAGE_SIZE, LIST_PAGE_SIZES, pageParam, pageRange, sizeParam } from '@/core/domain/page-range'

const STATUSES: AccountStatus[] = ['ACTIVE', 'SUSPENDED', 'RELEASED']
/** 계정 상태의 기본 — 활성 · 비활성(해제됨 제외). 다 풀면 `ALL`(전체, 해제됨 포함)을 적는다(예전 주소와 같다) */
const STATUS_DEFAULT: AccountStatus[] = ['ACTIVE', 'SUSPENDED']
/**
 * 필터 버튼(03-decisions 13-4 · 13-7) — 할 일 줄: 확인 필요(기본) · 관리 전용. 한 계정이 둘을 함께 가질 수 있어 OR · AND 를 고른다.
 * "전체" 는 줄을 모두 푼다 — 주소에는 `view=all`(예전 주소와 같다). 아무것도 없으면 기본 "확인 필요"
 */
const VIEWS = ['check', 'admin'] as const
type View = (typeof VIEWS)[number]
const VIEW_DEFAULT: View[] = ['check']

type Query = {
  /** 소프트웨어 · 계정 상태는 여럿 고른다(R-36) — 값이 하나뿐인 줄이라 늘 OR */
  softwareId?: QueryValue
  personId?: string
  /** 계정 상태 — 비우면 활성 · 비활성(기본), `ALL` 이면 해제됨까지 */
  status?: QueryValue
  view?: QueryValue
  viewOp?: QueryValue
  /** 머리 "계정 할당" 이 연 할당 칸(03-decisions 13-47) — `1` 이면 연다 */
  new?: string
  /** 페이지 · 건수(13-13 · 리뷰 R-353) */
  page?: string
  size?: string
}

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: ko.accountListTitle }

/**
 * 소프트웨어 계정(소프트웨어의 탭). **양방향 조회** — 소프트웨어로도 사람으로도 좁힌다(screens.md).
 * USER 는 자기 계정만 보이므로 필터를 숨긴다.
 *
 * **하는 일은 보기 · 회수 · 할당 셋**(03-decisions 13-47). 머리 "계정 할당" 이 `?new=1` 로 할당 칸을 열고
 * (소프트웨어 → 플랜 → 사용자), 표는 조회 전용 — 체크칸은 "회수 필요" 줄에만, 일괄 막대는 "고른 n건 회수 완료".
 * 회수 대기 묶음 · 좁힘별 할당 묶음 · 표의 직무로 고르기 · 여러 명 해제는 두지 않는다 — 회수 대기는 요약 카드 ·
 * "확인 필요" 버튼이, 사람 하나에 여러 개는 임직원 상세가, 직무로 해제는 소프트웨어 상세가 한다(03-flows 10).
 */
export default async function AccountListPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<Query>
}) {
  const ctx = await requireCtx()
  const tabs = tabsOf(ctx, '/accounts')
  const { locale } = await props.params
  const raw = await props.searchParams
  // 사람 조건은 uuid 만 — 다른 값은 무시한다(13-425 ④ · 리뷰 R-382)
  const q = { ...raw, personId: uuidOrUndefined(queryText(raw.personId)) }
  const all = canReadAllAccounts(ctx)
  const canWrite = canManageAccount(ctx)

  // 할당 칸은 열었을 때만 고를 사람을 읽는다 — 평소에는 닫혀 있다(13-47)
  const assigning = canWrite && q.new === '1'
  // 사용자 필터는 검색형 사람 선택(13-362 · 리뷰 R-280) — 임직원 전원을 싣지 않고 주소가 가리키는 사람만 읽는다
  const [software, picked, choices] = await Promise.all([
    listSoftware(ctx),
    all && typeof q.personId === 'string' && q.personId ? listPeopleByIds(ctx, [q.personId]) : Promise.resolve([]),
    assigning ? getAssignChoices(ctx) : Promise.resolve(null),
  ])

  const softwareIds = pickMany(q.softwareId, software.map((s) => s.id))
  // 하나만 골랐으면 그 소프트웨어로 좁힌 것이다
  const softwareId = softwareIds.length === 1 ? softwareIds[0] : undefined
  // 예전 선택 칸과 같은 범위 — 퇴사자 id 가 주소로 와도 거르지 않는다
  const chosen = picked.find((p) => p.status !== 'LEFT')
  const personId = all ? chosen?.id : undefined
  // 계정 상태(R-36) — 여럿 고른다. 없으면 기본(활성 · 비활성), `ALL` 이면 셋 다
  const statusRaw = listOf(q.status)
  const statuses = statusRaw.includes('ALL') ? STATUSES : statusRaw.length === 0 ? STATUS_DEFAULT : pickMany(statusRaw, STATUSES)
  // 필터 버튼(13-4 · 13-7). 버튼은 모든 계정을 보는 사람에게만 — 일반 임직원은 자기 계정만 본다
  const viewRaw = listOf(q.view)
  const views: View[] = !all || viewRaw.includes('all') ? [] : viewRaw.length === 0 ? VIEW_DEFAULT : pickMany(viewRaw, VIEWS)
  const viewOp = pickOp(q.viewOp, true)
  const base: AccountFilter = {
    softwareId,
    softwareIds: softwareIds.length > 1 ? softwareIds : undefined,
    personId,
    statuses,
  }
  // 업무 도구 확인 필요 줄(13-349 ⑤) — 소프트웨어 · 사람으로 좁히지 않은 "확인 필요" 에만. 관리 전용과 AND 로 고르면 없다
  const seatView = all && canWrite && views.includes('check') && !(views.includes('admin') && viewOp === 'and')
    && softwareIds.length === 0 && !personId
  const [rows, counts, seat] = await Promise.all([
    listAccounts(ctx, { ...base, needsCheck: views.includes('check'), adminOnly: views.includes('admin'), viewOp }, { withSameName: true }),
    all ? countAccountsByView(ctx, base) : Promise.resolve(null),
    all && canWrite ? listSeatChecks(ctx) : Promise.resolve(null),
  ])
  const seatRows = seatView && seat ? seat.rows : []
  // 페이지 이동(13-13 · 리뷰 R-353) — 계정 행 뒤에 업무 도구 행을 이어 한 목록으로 나눈다. 건수 · 결과 문장은 전체 기준, 체크칸은 이 페이지의 행에만
  const size = sizeParam(q.size, LIST_PAGE_SIZES, LIST_PAGE_SIZE)
  const sizeKeep = size === LIST_PAGE_SIZE ? undefined : String(size)
  const total = rows.length + seatRows.length
  const range = pageRange(total, size, pageParam(q.page))
  const pageRows = rows.slice(range.skip, range.skip + size)
  const pageSeatRows = seatRows.slice(Math.max(0, range.skip - rows.length), Math.max(0, range.skip + size - rows.length))
  // 다른 줄의 고른 값 — 주소에는 기본과 다를 때만 적는다
  const statusKeep = statuses.length === STATUSES.length ? ['ALL']
    : statuses.length === STATUS_DEFAULT.length && STATUS_DEFAULT.every((v) => statuses.includes(v)) ? undefined : statuses
  const viewKeep = {
    view: views.length === 0 ? 'all' : views.length === 1 && views[0] === 'check' ? undefined : views,
    viewOp: views.length > 1 && viewOp === 'and' ? 'and' : undefined,
  }
  const viewLabel: Record<View, string> = { check: ko.accountViewCheck, admin: ko.accountViewAdmin }
  const listPath = accountListHref(locale)
  // 표 조각의 key — 필터(상태 · 보기 · 소프트웨어 · 사용자)가 바뀌면 다른 목록이라 고른 줄과 완료 안내를 비운다. 페이지 · 건수는 같은 목록(13-411)
  const filterKey = [statuses.join(','), views.join(','), viewOp, softwareIds.join(','), personId ?? ''].join('|')
  // 필터 줄의 "거르기 n"(13-118) — 기본값과 다르게 고른 칸의 수. 계정 상태는 기본(활성 · 비활성)이 아닐 때만 센다
  const statusPicked = statusKeep !== undefined
  // 할당 칸을 여닫는 주소 — 다른 줄의 고른 값은 그대로 든다(소프트웨어 목록의 `?new=1` 과 같은 방식)
  const keepNow = () => appendKeep(new URLSearchParams(), { softwareId: softwareIds, personId: q.personId, status: statusKeep, ...viewKeep, size: sizeKeep })
  const closeAssign = (() => {
    const qs = keepNow().toString()
    return qs ? `${listPath}?${qs}` : listPath
  })()
  const openAssign = (() => {
    const qs = keepNow()
    qs.set('new', '1')
    return `${listPath}?${qs.toString()}`
  })()
  // 결과 문장(13-7) — 예: "확인 필요 AND 관리 전용 · AND 상태가 활성 OR 비활성 → 1건"
  const sentence = all ? filterSentence([
    { labels: views.map((v) => viewLabel[v]), op: viewOp },
    { subject: ko.sentenceStatus, labels: statuses.map((st) => ko.accountStatus[st]), op: 'or' },
    { subject: ko.sentenceSoftware, labels: softwareIds.map((id) => software.find((x) => x.id === id)!.name), op: 'or' },
    { subject: ko.sentencePerson, labels: personId && chosen ? [chosen.name] : [], op: 'or' },
  ], rows.length + seatRows.length) : null

  // 기본 플랜 하나뿐이면 소프트웨어 이름만(03-decisions 13-127)
  const plans = software.flatMap((s) =>
    s.plans.map((p) => ({ id: p.id, softwareId: s.id, name: s.plans.length === 1 && p.isDefault ? s.name : `${s.name} · ${p.name}` })),
  )

  return (
    <section className="accounts-page">
      <Tabs items={tabs} current="/accounts" locale={locale} />
      {/* 주 버튼 "계정 할당" — 머리 아래에 할당 칸을 연다(13-47, `?new=1`). 할당 권한이 있을 때만 */}
      <PageHead
        title={ko.accountListTitle}
        primary={canWrite ? <Link className="btn btn--primary" href={openAssign} scroll={false}>{ko.assign}</Link> : undefined}
      />

      {assigning && choices && (
        <AssignNew
          software={software.map((s) => ({ id: s.id, name: s.name, plans: s.plans.map((p) => ({ id: p.id, name: p.name ?? '—', used: p.used, seatTotal: p.seatTotal, isDefault: p.isDefault })) }))}
          choices={choices}
          closeHref={closeAssign}
        />
      )}

      {/*
        요약 띠는 두지 않는다(13-117) — 예전 카드 "퇴사자 계정 · 회수 필요" · "전체 계정" 은 바로 아래 필터 버튼 "확인 필요" · "전체" 와
        같은 숫자 · 같은 기준 · 같은 링크였다. 건수는 필터 버튼이 보인다.
        필터 줄(13-118) — 필터 버튼(13-4 · 13-7) 확인 필요(기본) · 전체 · 관리 전용. 확인 필요가 회수 대기다(따로 묶음을 두지 않는다, 13-47).
        둘을 함께 고르면 OR · AND. 고르기 칸은 모든 계정을 보는 사람에게만 — 고르면 곧바로(S-1), 체크 펼침 목록은 닫을 때 거른다
      */}
      {/*
        거르기 줄의 `key` 는 거르기 조건이다 — "필터 해제" 같은 같은 화면 링크(클라이언트 이동)로 조건이 바뀌면 칸을 새로 그린다.
        사람 고르기 칸(`defaultValue`)은 처음 값을 들고 있어 풀린 사람이 칸에 남는다(자산 목록 R-89 와 같은 길, 리뷰 R-91 나)
      */}
      {(counts || all) && (
        <FilterBar
          key={JSON.stringify({ softwareIds, personId, statusKeep, viewKeep })}
          label={ko.accountListTitle}
          buttons={counts && (
            <StatusFilter
              path={accountListHref(locale)} param="view" selected={views} op={viewOp} overlappable
              defaults={VIEW_DEFAULT} emptyToken="all" label={ko.accountListTitle}
              keep={{ softwareId: softwareIds, personId: q.personId, status: statusKeep, size: sizeKeep }}
              items={[
                { value: 'check', label: ko.accountViewCheck, count: counts.check },
                { value: null, label: ko.filterAll, count: counts.all },
                { value: 'admin', label: ko.accountViewAdmin, count: counts.admin },
              ]}
            />
          )}
          keep={all ? { ...viewKeep, size: sizeKeep } : sizeKeep ? { size: sizeKeep } : undefined}
          picked={[softwareIds.length > 0, Boolean(personId), statusPicked].filter(Boolean).length}
        >
          {all && (
            <>
          <CheckMenu name="softwareId" label={ko.colSoftware} allLabel={ko.filterAll} selected={softwareIds}
            options={software.map((x) => ({ value: x.id, label: x.name }))} />
          <div>
            <label htmlFor="personId">{ko.colPerson}</label>
            <PersonPick id="personId" name="personId" source={PICK_ASSIGNABLE} label={ko.colPerson} emptyLabel={ko.filterAll} submitOnChange
              value={chosen ?? null} />
          </div>
          {/* 계정 상태 — 기본 활성 · 비활성(해제됨 제외). 다 풀면 전체(해제됨 포함) */}
          <CheckMenu name="status" label={ko.colStatus} allLabel={ko.accountStatusAll} selected={statuses} emptyToken="ALL"
            options={STATUSES.map((st) => ({ value: st, label: ko.accountStatus[st] }))} />
            </>
          )}
        </FilterBar>
      )}

      {sentence && <p className="filter-sentence" aria-label={ko.filterOp.sentenceLabel}>{sentence}</p>}
      {/* 연결하지 않은 업무 도구 라이선스(13-349 ⑤) — 목록 위 회색 한 줄, 이름은 title. 0 이면 숨김 */}
      {seatView && seat && seat.unlinked.length > 0 && (
        <p className="form-help accounts__seat-unlinked" title={seat.unlinked.join('\n')}>{ko.seatUnlinked(seat.unlinked.length)}</p>
      )}

      {/*
        거른 0건은 "조건에 맞는 계정이 없습니다" 와 거르기 풀기(리뷰 R-66 다) — 기본(활성 · 비활성 · 확인 필요)도 거르기다.
        모두 푼 목록(상태 전체 · 보기 전체 · 소프트웨어 · 사용자 없음)이 비었을 때만 지금 문구
      */}
      {/*
        조회 전용(S-6) — 플랜 · 관리자 · 좌석 · 상태는 소프트웨어 상세의 같은 표에서 바꾼다. 행 끝 · 체크칸은 처리할 줄에만(13-47).
        빈 목록 안내도 표 조각 안에서 그린다 — "회수 완료" 로 모두 처리한 뒤에도 완료 안내가 같은 자리에 남는다(13-411).
        필터가 바뀌면 다른 목록이라 조각을 새로 그려 안내를 비운다(페이지 이동은 같은 목록이라 남는다)
      */}
      <AccountRows readOnly rows={pageRows} plans={plans} canWrite={canWrite} showPerson={all} seatSyncOn={seat?.lastSyncOn ?? null}
        key={filterKey}
        seat={pageSeatRows.length > 0 ? { rows: pageSeatRows, pickSource: PICK_ASSIGNABLE } : null}
        empty={rows.length === 0 && seatRows.length === 0 ? (
          <ListEmpty
            filtered={!(statuses.length === STATUSES.length && views.length === 0 && softwareIds.length === 0 && !personId)}
            empty={ko.accountEmpty} filteredText={ko.accountFilterEmpty}
            resetHref={`${listPath}?${appendKeep(new URLSearchParams(), { status: ['ALL'], view: all ? 'all' : undefined })}`}
          />
        ) : null}
      />
      {/* 페이지 이동 · 건수 선택(13-13 · 리뷰 R-353) — 필터 버튼 건수와 결과 문장은 페이지와 관계없이 전체다 */}
      {total > 0 && (
        <Pager
          path={listPath} range={range} total={total}
          keep={{ softwareId: softwareIds, personId: q.personId, status: statusKeep, ...(all ? viewKeep : {}), size: sizeKeep }}
          sizes={LIST_PAGE_SIZES} size={size} defaultSize={LIST_PAGE_SIZE}
        />
      )}
    </section>
  )
}
