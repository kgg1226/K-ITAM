import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { ListEmpty } from '@/core/ui/list-empty'
import { FilterBar } from '@/core/ui/filter-bar'
import { StatusFilter } from '@/core/ui/status-filter'
import { CheckMenu } from '@/core/ui/check-menu'
import { filterSentence, listOf, pickMany, pickOp, type QueryValue } from '@/core/domain/multi-filter'
import { personOptionLabel } from '@/core/domain/person-sub'
import { Pager } from '@/core/ui/pager'
import { pageParam, sizeParam } from '@/core/domain/page-range'
import { canExport, canRegisterAsset, canSeeField } from '@/core/domain/auth/policy'
import { listLeafClasses } from '@/modules/classification/reads'
import { listAssignablePeople, listOrgOptions } from '@/modules/directory/reads'
import {
  ASSET_PAGE_SIZE, ASSET_PAGE_SIZES, countAssetsByStatus, getAttrEmptyFilter, listAssetPage, type AssetButton, type AssetFilter,
  type DateWindow,
} from '../service'
import { AssetTable } from './asset-table'
import { assetListEmptyText } from '../rules'
import { managerText } from '@/core/locales/ko'
import { ko } from '../locales/ko'
import { fields } from '../visibility'
import { assetListHref, assetNewHref } from '@/core/ui/links'
import { uuidOrUndefined } from '@/core/http/page-guard'

const WINDOWS: DateWindow[] = ['month', 'past']
/** 필터 버튼의 값과 순서(03-decisions 13-2) — 전체(값 없음) · 사용 중 · 재고 · 초기화 필요 · 수리 중 · 분실 · 폐기 */
const BUTTONS: readonly AssetButton[] = ['IN_USE', 'IN_STOCK', 'WIPE_REQUIRED', 'REPAIR', 'LOST', 'DISPOSED']

type Query = {
  /** 분류 · 사용자 · 조직은 여럿 고른다(R-36) — `classId=a&classId=b`. 값이 하나뿐인 줄이라 늘 OR */
  classId?: QueryValue
  /** 필터 버튼(13-2), 여럿 고른다(R-36). 대시보드 · 오늘 할 일 카드가 예전에 쓰던 `opStatus` 도 같은 뜻으로 받는다 */
  status?: QueryValue
  /** 필터 버튼 줄의 묶음 — `and` 면 AND("사용 중 AND 분실"), 없으면 OR */
  statusOp?: QueryValue
  opStatus?: QueryValue
  holderId?: QueryValue
  orgId?: QueryValue
  warranty?: string
  eol?: string
  auditUnchecked?: string
  managerLeft?: string
  /** 관리 책임자(임직원 상세 "관리하는 자산 n개" 에서 옴, step-U U-12k) */
  managerId?: string
  /** 속성 정의 id — 그 속성 값이 빈 자산만(속성 수정 칸의 "빈 자산 n대 보기 →", 03-decisions 13-69 · 13-95, 리뷰 R-43) */
  attrEmpty?: string
  q?: string
  /** 쪽 번호(03-decisions S-5, step-U U-12c). 거르기를 바꾸면 1쪽부터 본다 */
  page?: string
  /** 한 쪽 건수(03-decisions 13-13) — 10 · 25 · 50 · 100 · 250 · 500, 그 밖의 값은 50 */
  size?: string
}

/** 질의 값을 목록 안의 값으로만 좁힌다. 그대로 넘기면 Prisma 까지 내려가 500 이 된다. */
function pick<T extends string>(value: string | undefined, allowed: readonly T[]): T | undefined {
  return value && (allowed as readonly string[]).includes(value) ? (value as T) : undefined
}

export default async function AssetListPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<Query>
}) {
  const ctx = await requireCtx()
  const tabs = tabsOf(ctx, '/assets')
  const { locale } = await props.params
  const q = await props.searchParams

  // 사용자가 이 사람에게 숨김이면 사용자 · 조직 필터를 그리지 않는다. 주소로 넣어도 service 가 무시한다(05-questions U4-5).
  const seeHolder = canSeeField(ctx, fields.holder)
  // 등록 · "관리 책임자 재지정 필요" 거르기는 `asset` 수정 권한에게만(05-questions X-2)
  const canRegister = canRegisterAsset(ctx)

  // 고를 수 있는 값을 먼저 읽는다. 자산 질의는 이 목록에 있는 id 만 받는다.
  const [classes, people, orgs] = await Promise.all([
    listLeafClasses(ctx),
    seeHolder ? listAssignablePeople(ctx) : Promise.resolve([]),
    seeHolder ? listOrgOptions(ctx) : Promise.resolve([]),
  ])

  // 버튼 밖의 조건 — 목록과 건수가 같은 것을 쓴다(04-ui "필터 버튼": 같은 조건 · 같은 권한).
  // 여러 개 고르기(R-36) — 분류 · 사용자 · 조직은 값이 하나뿐인 줄(OR 잠금), 필터 버튼 줄은 겹칠 수 있다(OR · AND)
  const statuses = pickMany(listOf(q.status).length > 0 ? q.status : q.opStatus, BUTTONS)
  const statusOp = pickOp(q.statusOp, true)
  const classIds = pickMany(q.classId, classes.map((c) => c.id))
  const holderIds = pickMany(q.holderId, people.map((p) => p.id))
  const orgIds = pickMany(q.orgId, orgs.map((o) => o.id))
  const filter: AssetFilter = {
    classIds, holderIds, orgIds,
    warranty: pick(q.warranty, WINDOWS),
    eol: pick(q.eol, WINDOWS),
    auditUnchecked: q.auditUnchecked === '1' || undefined,
    // 관리 책임자 재지정 필요 — 맡은 사람이 퇴사한 자산만(02-data-model `asset.managerId`). 고칠 수 있는 사람에게만 보인다
    managerLeft: canRegister && q.managerLeft === '1' ? true : undefined,
    managerId: uuidOrUndefined(q.managerId),
    // 값이 빈 자산(R-43) — 다른 거르기와 달리 틀린 값도 버리지 않는다. service 가 0건과 까닭으로 받는다(13-95 조건 3)
    attrEmpty: q.attrEmpty?.trim() || undefined,
    q: q.q?.trim() || undefined,
  }
  const [list, counts, attrEmpty] = await Promise.all([
    listAssetPage(ctx, { ...filter, statuses, statusOp }, pageParam(q.page), sizeParam(q.size, ASSET_PAGE_SIZES, ASSET_PAGE_SIZE)),
    countAssetsByStatus(ctx, filter),
    filter.attrEmpty ? getAttrEmptyFilter(ctx, filter.attrEmpty) : Promise.resolve(null),
  ])
  const { rows, total, range, size } = list
  // 거르기 조건 — 바뀌면 고른 행이 풀린다(표의 열쇠). 쪽 · 쪽 크기는 여기 없다 — 넘겨도 고른 행이 남는다(13-13)
  const keep = {
    classId: classIds, holderId: holderIds, orgId: orgIds, warranty: q.warranty, eol: q.eol,
    auditUnchecked: q.auditUnchecked, managerLeft: q.managerLeft, managerId: filter.managerId, attrEmpty: filter.attrEmpty, q: q.q,
  }
  // 필터 버튼 줄의 고른 값 — 고르기 칸 · 쪽 이동이 들고 간다. 묶음은 고른 값이 있을 때만
  const statusKeep = { status: statuses, statusOp: statuses.length > 0 && statusOp === 'and' ? 'and' : undefined }
  // 쪽 크기는 거르기를 바꿔도 들고 간다. 기본값이면 주소에서 뺀다
  const sizeKeep = size !== ASSET_PAGE_SIZE ? String(size) : undefined
  const buttonLabel = (b: AssetButton) => (b === 'LOST' ? ko.incidentStatus.LOST! : ko.opStatus[b]!)
  const nameOf = <T extends { id: string }>(xs: T[], label: (x: T) => string) => (ids: string[]) =>
    ids.map((id) => label(xs.find((x) => x.id === id)!))
  // 결과 문장(13-7) — 표 위 한 줄, 고른 조건을 AND · OR 그대로
  const windowText = (w: string | undefined): string[] => (w === 'month' ? [ko.windowMonth] : w === 'past' ? [ko.windowPast] : [])
  const sentence = filterSentence([
    { labels: statuses.map(buttonLabel), op: statusOp },
    { subject: ko.sentenceClass, labels: nameOf(classes, (c) => c.name)(classIds), op: 'or' },
    { subject: ko.sentenceHolder, labels: nameOf(people, (p) => p.name)(holderIds), op: 'or' },
    { subject: ko.sentenceOrg, labels: nameOf(orgs, (o) => o.path)(orgIds), op: 'or' },
    { subject: ko.sentenceWarranty, labels: windowText(filter.warranty), op: 'or' },
    { subject: ko.sentenceEol, labels: windowText(filter.eol), op: 'or' },
    { labels: filter.auditUnchecked ? [ko.filterAudit] : [], op: 'or' },
    { labels: filter.managerLeft ? [managerText.left] : [], op: 'or' },
    {
      subject: managerText.sentence,
      labels: filter.managerId ? [people.find((p) => p.id === filter.managerId)?.name ?? managerText.picked] : [],
      op: 'or',
    },
    { labels: attrEmpty && 'label' in attrEmpty ? [ko.attrEmptyTag(attrEmpty.label)] : [], op: 'or' },
    { subject: ko.sentenceSearch, labels: filter.q ? [`"${filter.q}"`] : [], op: 'or' },
  ], total)
  // 빈 목록의 말(13-174 ⑥ · 리뷰 R-89 가) — 결과 문장이 있거나(필터 버튼 · 고르기 칸 · 검색) "값이 빈 자산" 이 걸렸으면 거른 0건이다.
  // 거르기 풀기는 쪽 크기만 들고 간다(쪽 크기는 거르기가 아니다)
  const filtered = sentence !== null || filter.attrEmpty !== undefined
  const emptyText = assetListEmptyText({ filtered, canRegister })
  // "값이 빈 자산" 꼬리표를 누르면 그 거르기만 풀린다 — 나머지 조건 · 필터 버튼 · 쪽 크기는 들고 간다
  const withoutAttrEmpty = assetListHref(locale, { ...keep, attrEmpty: undefined, ...statusKeep, size: sizeKeep })

  return (
    <section className="assets">
      <Tabs items={tabs} current="/assets" locale={locale} />
      <PageHead
        title={ko.listTitle}
        desc={ko.listHelp}
        primary={canRegister ? <Link className="btn btn--primary" href={assetNewHref(locale)}>{ko.addAsset}</Link> : undefined}
      />

      {/*
        필터 줄(13-118) — 필터 버튼(03-decisions 13-2 · 13-7) · 고르기 칸 · 검색을 한 줄에. "전체" 는 폐기를 포함한다. 0건인 버튼은 맨 끝 ⋯ 안으로 접고,
        고른 버튼은 0건이어도 줄에 남긴다. 여럿 고르고 줄 끝에서 OR · AND 를 바꾼다 — 운영 상태와 분실이 겹친다("사용 중 AND 분실").
        고르면 곧바로 거른다 — "조회" 버튼 없음(S-1), 체크 펼침 목록은 닫을 때 거른다. 운영 상태 · 사고 상태는 필터 버튼이 맡는다.
        720px 아래에서는 고르기 칸 · 체크를 "거르기 n" 으로 접는다 — 고른 것이 있으면 펼친 채
      */}
      {/*
        거르기 줄의 `key` 는 거르기 조건이다 — "필터 해제" 같은 같은 화면 링크(클라이언트 이동)로 조건이 바뀌면 칸을 새로 그린다.
        고르기 칸(`defaultValue`)은 처음 값을 들고 있어 풀린 조건이 칸에 남는다(리뷰 R-88 과 같은 길, R-89 가)
      */}
      <FilterBar
        key={JSON.stringify(keep)}
        label={ko.listTitle}
        buttons={(
          <StatusFilter
            path={assetListHref(locale)} param="status" selected={statuses} op={statusOp} overlappable
            keep={{ ...keep, size: sizeKeep }} label={ko.colOpStatus} collapseEmpty
            items={[
              { value: null, label: ko.filterAll, count: counts.total },
              ...BUTTONS.map((b) => ({ value: b, label: buttonLabel(b), count: counts[b] })),
            ]}
          />
        )}
        // 고른 필터 버튼을 들고 간다 — 고르기 칸을 바꿔도 버튼이 풀리지 않게
        keep={{ ...statusKeep, managerId: filter.managerId, attrEmpty: filter.attrEmpty, size: sizeKeep }}
        picked={[
          classIds.length > 0, seeHolder && holderIds.length > 0, seeHolder && orgIds.length > 0,
          Boolean(q.warranty), Boolean(q.eol), q.auditUnchecked === '1', canRegister && q.managerLeft === '1',
        ].filter(Boolean).length}
        search={(
          <div>
            <label htmlFor="q">{ko.searchAsset}</label>
            <input id="q" name="q" type="search" defaultValue={q.q ?? ''} />
          </div>
        )}
      >
        <CheckMenu name="classId" label={ko.colClass} allLabel={ko.filterAll} selected={classIds}
          options={classes.map((c) => ({ value: c.id, label: `${c.name} (${c.code})` }))} />
        {seeHolder && (
          <>
            {/* 사용자 줄은 "이름 (조직 · 직책)" — 같은 이름을 가른다(03-decisions 13-176 ⑤, 리뷰 R-91 나).
                지적이 "관리 책임자" 라 부른 칸이 이것이다 — 관리 책임자 거르기(`managerId`)는 고르기 칸이 아니라 링크다 */}
            <CheckMenu name="holderId" label={ko.filterHolder} allLabel={ko.filterAll} selected={holderIds}
              options={people.map((p) => ({ value: p.id, label: personOptionLabel(p) }))} />
            <CheckMenu name="orgId" label={ko.filterOrg} allLabel={ko.filterAll} selected={orgIds}
              options={orgs.map((o) => ({ value: o.id, label: o.path }))} />
          </>
        )}
        <div>
          <label htmlFor="warranty">{ko.filterWarranty}</label>
          <select id="warranty" name="warranty" defaultValue={q.warranty ?? ''}>
            <option value="">{ko.filterAll}</option>
            <option value="month">{ko.windowMonth}</option>
            <option value="past">{ko.windowPast}</option>
          </select>
        </div>
        <div>
          <label htmlFor="eol">{ko.filterEol}</label>
          <select id="eol" name="eol" defaultValue={q.eol ?? ''}>
            <option value="">{ko.filterAll}</option>
            <option value="month">{ko.windowMonth}</option>
            <option value="past">{ko.windowPast}</option>
          </select>
        </div>
        <div className="assets__check">
          <input id="auditUnchecked" name="auditUnchecked" type="checkbox" value="1"
            defaultChecked={q.auditUnchecked === '1'} />
          <label htmlFor="auditUnchecked">{ko.filterAudit}</label>
        </div>
        {canRegister && (
          <div className="assets__check">
            <input id="managerLeft" name="managerLeft" type="checkbox" value="1" defaultChecked={q.managerLeft === '1'} />
            <label htmlFor="managerLeft">{managerText.left}</label>
          </div>
        )}
      </FilterBar>

      {/*
        값이 빈 자산(R-43) — 걸린 거르기를 꼬리표로 보이고 누르면 푼다. 걸 수 없으면(없는 정의 · 상세 정보 숨김) 무시하지 않고
        0건과 까닭을 보인다(13-95 조건 3) — 무시하면 걸러진 줄 알고 전체를 보게 된다
      */}
      {attrEmpty && (
        <p className="assets__attr-empty" role={'blocked' in attrEmpty ? 'status' : undefined}>
          {'blocked' in attrEmpty && <span>{ko.attrEmptyBlocked[attrEmpty.blocked]} </span>}
          <Link className="tag tag--clear" href={withoutAttrEmpty}
            aria-label={'label' in attrEmpty ? ko.attrEmptyClear(attrEmpty.label) : ko.attrEmptyClearBlocked}>
            {'label' in attrEmpty ? ko.attrEmptyTag(attrEmpty.label) : ko.attrEmptyClearBlocked} <span aria-hidden="true">×</span>
          </Link>
        </p>
      )}

      {sentence && <p className="filter-sentence" aria-label={ko.filterOp.sentenceLabel}>{sentence}</p>}

      {/*
        행 선택 · 일괄 처리 막대(S-5 · 13-10 · 13-13). 열쇠는 거르기 조건만 — 거르기를 바꾸면 선택이 풀리고,
        쪽 · 쪽 크기를 바꾸면 같은 표가 다시 그려져 고른 행이 남는다. 처리 뒤 그 쪽이 비어도 결과를 보이도록 표는 늘 둔다
      */}
      <AssetTable
        key={JSON.stringify({ ...keep, ...statusKeep })}
        rows={rows} locale={locale}
        people={seeHolder ? people.map((p) => ({ id: p.id, name: p.name, orgName: p.orgName, title: p.title })) : null}
        canExport={canExport(ctx)}
        empty={
          <ListEmpty
            className="assets__empty" filtered={filtered} empty={emptyText} filteredText={emptyText}
            resetHref={assetListHref(locale, { size: sizeKeep })}
          />
        }
      />
      {/* 쪽 이동 · 쪽 크기(S-5 · 13-13) — 필터 버튼 건수는 쪽과 관계없이 전체다 */}
      <Pager
        path={assetListHref(locale)} range={range} total={total}
        keep={{ ...keep, ...statusKeep, size: sizeKeep }}
        sizes={ASSET_PAGE_SIZES} size={size} defaultSize={ASSET_PAGE_SIZE}
      />
    </section>
  )
}
