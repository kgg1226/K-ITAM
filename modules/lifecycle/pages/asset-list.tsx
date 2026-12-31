import { WorkCondition } from '@/core/ui/work-condition'
import Link from 'next/link'
import { SHARED_HOLDER } from '@/core/domain/asset/rules'
import { requireCtx } from '@/core/auth/require-ctx'
import { tabsOf, vendorNamesOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { ListEmpty } from '@/core/ui/list-empty'
import { FilterBar } from '@/core/ui/filter-bar'
import { StatusFilter } from '@/core/ui/status-filter'
import { CheckMenu } from '@/core/ui/check-menu'
import { PersonPickMenu } from '@/core/ui/person-pick'
import { filterSentence, queryText, type QueryValue } from '@/core/domain/multi-filter'
import { Pager } from '@/core/ui/pager'
import { pageParam, sizeParam } from '@/core/domain/page-range'
import { canExport, canSeeField } from '@/core/domain/auth/policy'
import { exportAssetsHref } from '@/core/ui/export-pick'
import {
  ASSET_PAGE_SIZE, ASSET_PAGE_SIZES, countAssetsByStatus, getAssetListFigures, getAttrEmptyFilter, listAssetPage, listAssetQueryChoices, countPendingPublicCandidates, listSiteWorkVendors, siteWorkOn, type AssetButton,
} from '../service'
import { AssetTable } from './asset-table'
import { AssetInfoCards } from './asset-info-cards'
import { kstToday } from '@/core/domain/day'
import { ASSET_BUTTONS, ASSET_EOL_WINDOWS, ASSET_WINDOWS, LOCATION_NONE, RECOVERY_FILTERS, vendorSuggestions, assetFilterOf, assetListEmptyText, assetQueryOf, assetSentenceRows } from '../rules'
import { cloudText, managerText, publicText } from '@/core/locales/ko'
import { canSeeCloudCheck } from '@/core/app/cloud/read'
import { ko } from '../locales/ko'
import { fields } from '../visibility'
import { assetHref, assetListHref, assetNewHref, cloudCheckHref } from '@/core/ui/links'
import { PICK_ASSIGNABLE } from '@/modules/directory/reads'

/** 필터 버튼의 값과 순서(03-decisions 13-2) — 주소 풀기와 같은 목록(service) */
const BUTTONS = ASSET_BUTTONS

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
  /** 보안 미준수(13-278) — 오늘 할 일에서 온다. 필터 줄 조작은 없다 */
  security?: string
  /** 목록에 없음(13-280) — 클라우드 목록 대조 결과 · 오늘 할 일에서 온다(`missing`) */
  cloud?: string
  /** 자동 확인 실패(03-flows 33) — 오늘 할 일에서 온다(`fail`) */
  domain?: string
  /** 무상 수리 만료 30일 안 · 지난 것(13-401 ③ · R-354) — 오늘 할 일 "30일 안에 만료" 에서 온다(`warranty`). 필터 줄 조작은 없다 */
  due?: string
  /** 복구 계획(03-flows 40 · R-256) — core · none · untested · stale. 칸이 없으면(기능 꺼짐 · 핵심 자산 0대) 무시된다 */
  recovery?: string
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

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: ko.listTitle }

export default async function AssetListPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<Query>
}) {
  const ctx = await requireCtx()
  const tabs = tabsOf(ctx, '/assets')
  const { locale } = await props.params
  const raw = await props.searchParams
  // 글자 조건은 공용 함수로 읽는다 — 같은 이름이 여럿이면 첫 값, 널 문자 제거(13-425 ④ · 리뷰 R-382)
  const q = { ...raw, q: queryText(raw.q) }

  // 사용자가 이 사람에게 숨김이면 사용자 · 조직 필터를 그리지 않는다. 주소로 넣어도 service 가 무시한다(05-questions U4-5).
  const seeHolder = canSeeField(ctx, fields.holder)

  // 고를 수 있는 값을 먼저 읽는다. 자산 질의는 이 목록에 있는 id 만 받는다. 등록 · "관리 책임자 재지정 필요" 거르기는 `asset` 수정
  // 권한에게만(05-questions X-2). 주소 풀기는 내보내기 화면의 "자산 목록 — 거른 조건" 과 같은 함수다(13-183)
  const choices = await listAssetQueryChoices(ctx, q)
  const pendingPublic = choices.mark ? await countPendingPublicCandidates(ctx) : 0
  const { classes, people, orgs, canRegister } = choices
  const parsed = assetFilterOf(q, choices)

  // 버튼 밖의 조건 — 목록과 건수가 같은 것을 쓴다(04-ui "필터 버튼": 같은 조건 · 같은 권한).
  // 여러 개 고르기(R-36) — 분류 · 사용자 · 조직은 값이 하나뿐인 줄(OR 잠금), 필터 버튼 줄은 겹칠 수 있다(OR · AND)
  const { filter, statuses, statusOp } = parsed
  const classIds = filter.classIds ?? []
  const holderIds = filter.holderIds ?? []
  const orgIds = filter.orgIds ?? []
  const [list, counts, figures, attrEmpty] = await Promise.all([
    listAssetPage(ctx, { ...filter, statuses, statusOp }, pageParam(q.page), sizeParam(q.size, ASSET_PAGE_SIZES, ASSET_PAGE_SIZE)),
    countAssetsByStatus(ctx, filter),
    // 위 세 카드(13-234 · R-152) — 필터 버튼 건수와 같은 조건
    getAssetListFigures(ctx, filter),
    filter.attrEmpty ? getAttrEmptyFilter(ctx, filter.attrEmpty) : Promise.resolve(null),
  ])
  const { rows, total, range, size } = list
  // 일괄 작업 기록(03-flows 45 · R-276) — 기능이 켜지고 고를 수 있는 줄이 있을 때만 창의 값을 읽는다. 대상 판정은 줄마다(`siteWork`)
  const siteWork = siteWorkOn(ctx) && (canRegister || rows.some((r) => r.canAct))
    ? {
        pickSource: PICK_ASSIGNABLE,
        me: ctx.personId,
        vendors: vendorSuggestions(await vendorNamesOf(ctx), await listSiteWorkVendors(ctx)),
        today: kstToday(),
      }
    : null
  // 거르기 조건 — 바뀌면 고른 행이 풀린다(표의 열쇠). 쪽 · 쪽 크기는 여기 없다 — 넘겨도 고른 행이 남는다(13-13)
  const keep = {
    classId: classIds, holderId: holderIds, orgId: orgIds, warranty: q.warranty, eol: q.eol,
    auditUnchecked: q.auditUnchecked, managerLeft: q.managerLeft, managerId: filter.managerId, attrEmpty: filter.attrEmpty, q: q.q,
    security: filter.security ? 'fail' : undefined,
    cloud: filter.cloudMissing ? 'missing' : undefined,
    domain: filter.domainFail ? 'fail' : undefined,
    due: filter.dueWarranty ? 'warranty' : undefined,
    recovery: filter.recovery,
    location: filter.location,
  }
  // 필터 버튼 줄의 고른 값 — 고르기 칸 · 쪽 이동이 들고 간다. 묶음은 고른 값이 있을 때만
  const statusKeep = { status: statuses, statusOp: statuses.length > 0 && statusOp === 'and' ? 'and' : undefined }
  // 쪽 크기는 거르기를 바꿔도 들고 간다. 기본값이면 주소에서 뺀다
  const sizeKeep = size !== ASSET_PAGE_SIZE ? String(size) : undefined
  const buttonLabel = (b: AssetButton) => (b === 'LOST' ? ko.incidentStatus.LOST! : ko.opStatus[b]!)
  // 결과 문장(13-7) — 표 위 한 줄, 고른 조건을 AND · OR 그대로. 내보내기 화면의 "거른 조건(…)" 과 같은 줄(service)
  const sentence = filterSentence(assetSentenceRows(parsed, choices, attrEmpty && 'label' in attrEmpty ? attrEmpty.label : null), total)
  // 빈 목록의 말(13-174 ⑥ · 리뷰 R-89 가) — 결과 문장이 있거나(필터 버튼 · 고르기 칸 · 검색) "값이 빈 자산" 이 걸렸으면 거른 0건이다.
  // 거르기 풀기는 쪽 크기만 들고 간다(쪽 크기는 거르기가 아니다)
  const filtered = sentence !== null || filter.attrEmpty !== undefined
  const emptyText = assetListEmptyText({ filtered, canRegister })
  // "값이 빈 자산" 꼬리표를 누르면 그 거르기만 풀린다 — 나머지 조건 · 필터 버튼 · 쪽 크기는 들고 간다
  const withoutAttrEmpty = assetListHref(locale, { ...keep, attrEmpty: undefined, ...statusKeep, size: sizeKeep })
  // "이 조건으로 내보내기 →"(13-183) — 거르기가 하나라도 걸렸고 `export` 수정이 있을 때만. 받은 거르기 값만 넘긴다(쪽 · 쪽 크기 · 정렬 없음).
  // 내보내기 화면과 내보낼 때 서버가 같은 함수로 다시 거른다 — 화면의 id 목록을 넘기지 않는다
  const exportHref = filtered && canExport(ctx) ? exportAssetsHref(locale, assetQueryOf(parsed)) : null

  return (
    <section className="assets">
      <Tabs items={tabs} current="/assets" locale={locale} />
      <PageHead
        title={ko.listTitle}
        primary={canRegister ? <Link className="btn btn--primary" href={assetNewHref(locale)}>{ko.addAsset}</Link> : undefined}
        // 클라우드 목록 대조(13-280 ④) — 연동한 설치처에서 자산을 등록할 수 있는 사람만. 연동하지 않으면 ⋯ 자체가 없다
        more={canSeeCloudCheck(ctx) ? [{ label: cloudText.menu, href: cloudCheckHref(locale) }] : undefined}
      />

      {/*
        인포그래픽형 세 카드(03-decisions 13-234 · 리뷰 R-152, 시안 AssetsInfo) — 운영 상태 · 분류 · 무상 수리 만료. 항목을 누르면 그 값으로
        거른다 — 지금 거르기 · 쪽 크기는 들고 가고, 필터 버튼 줄은 누른 값 하나로 바꾼다(분류는 고른 분류 하나로)
      */}
      <AssetInfoCards
        counts={counts} figures={figures}
        statusHref={(b) => assetListHref(locale, { ...keep, status: [b], size: sizeKeep })}
        classHref={(id) => assetListHref(locale, { ...keep, classId: [id], ...statusKeep, size: sizeKeep })}
        warrantyHref={(id) => assetHref(locale, id)}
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
          Boolean(q.warranty), Boolean(q.eol), Boolean(filter.recovery), Boolean(filter.mark), q.auditUnchecked === '1', canRegister && q.managerLeft === '1',
          Boolean(filter.location),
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
            {/* 사람을 고르는 칸의 줄은 "이름 (조직 · 직책)"(13-176 ⑤, 리뷰 R-91 나) */}
            {/* 검색형 사람 선택(13-362 · 리뷰 R-280) — 전원을 싣지 않고 고른 사람만 칩으로. 맨 위 고정 값 "공용"(R-273) */}
            <PersonPickMenu name="holderId" label={ko.filterHolder} allLabel={ko.filterAll} source={PICK_ASSIGNABLE}
              extras={[{ value: SHARED_HOLDER, label: ko.sharedHolder }]}
              selected={holderIds.map((v) => ({ value: v, label: v === SHARED_HOLDER ? ko.sharedHolder : people.find((p) => p.id === v)?.name ?? v }))} />
            <CheckMenu name="orgId" label={ko.filterOrg} allLabel={ko.filterAll} selected={orgIds}
              options={orgs.map((o) => ({ value: o.id, label: o.path }))} />
          </>
        )}
        <div>
          <label htmlFor="warranty">{ko.filterWarranty}</label>
          <select id="warranty" name="warranty" defaultValue={q.warranty ?? ''}>
            <option value="">{ko.filterAll}</option>
            {ASSET_WINDOWS.map((w) => <option key={w} value={w}>{ko.window[w]}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="eol">{ko.filterEol}</label>
          <select id="eol" name="eol" defaultValue={q.eol ?? ''}>
            <option value="">{ko.filterAll}</option>
            {/* "올해" · "내년" 은 한국 시간 달력 해(13-199 ①) — 하드웨어 상세의 분류 · 내년 교체 예상가 링크가 이 값으로 온다 */}
            {ASSET_EOL_WINDOWS.map((w) => <option key={w} value={w}>{ko.window[w]}</option>)}
          </select>
        </div>
        {/* 복구 계획(03-flows 40 · 13-302 · R-256) — 기능 `recovery-plan` 이 켜졌고 핵심 자산이 1대 이상일 때만. 칸 안 · 행에 색 · 태그 없음 */}
        {choices.recovery && (
          <div>
            <label htmlFor="recovery">{ko.recovery.filter}</label>
            <select id="recovery" name="recovery" defaultValue={filter.recovery ?? ''}>
              <option value="">{ko.recovery.filterAll}</option>
              {RECOVERY_FILTERS.map((v) => <option key={v} value={v}>{ko.recovery.filterValue[v]}</option>)}
            </select>
          </div>
        )}
        {/* 외부 공개(03-flows 42 · 13-319 ① · R-271) — 기능 `public-servers` 가 켜졌고 클라우드 연동 또는 후보 · 확인 줄이 있을 때만.
            "공개 후보 n" 은 대기 후보가 있을 때만, 누르면 `mark=candidate` */}
        {/* 약한 설정(03-flows 26 · 13-320 · R-272) — 기능 `wireless-check` 가 켜졌고 무선 AP 분류가 있을 때 같은 칸에 값 하나. 값마다 제 조건일 때만 */}
        {/* 인터넷 통제(03-flows 26 · 13-322 · R-274) — 기능 `internet-control` 이 켜졌고 대상 기준이 하나라도 켜졌을 때 같은 칸에 값 하나 */}
        {(choices.mark || choices.weak || choices.internet) && (
          <div className="assets__mark">
            <label htmlFor="mark">{publicText.filter}</label>
            <select id="mark" name="mark" defaultValue={filter.mark === 'public' || filter.mark === 'weak' || filter.mark === 'internet' ? filter.mark : ''}>
              <option value="">{publicText.filterAll}</option>
              {choices.mark && <option value="public">{publicText.filterPublic}</option>}
              {choices.weak && <option value="weak">{ko.wireless.filterWeak}</option>}
              {choices.internet && <option value="internet">{ko.internet.filter}</option>}
            </select>
            {pendingPublic > 0 && (
              <Link className="assets__mark-pending" href={assetListHref(locale, { mark: 'candidate' })}>
                {publicText.pendingLabel} <span className="tnum">{pendingPublic}</span>
              </Link>
            )}
          </div>
        )}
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
        {/* 설치 위치(03-flows 26 · 13-316 · R-268) — 필터 줄 끝. 목록이 하나라도 있을 때만 */}
        {choices.locations && choices.locations.length > 0 && (
          <div>
            <label htmlFor="location">{ko.location.filter}</label>
            <select id="location" name="location" defaultValue={filter.location ?? ''}>
              <option value="">{ko.location.filterAll}</option>
              {choices.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              <option value={LOCATION_NONE}>{ko.location.unassigned}</option>
            </select>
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

      {(sentence || exportHref) && (
        <div className="assets__result">
          {/* 30일 안에 만료(13-401 ③ · R-354) — 오늘 할 일에서 연 조건은 결과 문장 끝 "조건 해제" 로 이 조건만 푼다(다른 거르기 · 버튼 · 쪽 크기는 그대로) */}
          {sentence && filter.dueWarranty
            ? <WorkCondition text={sentence} clearHref={assetListHref(locale, { ...keep, due: undefined, ...statusKeep, size: sizeKeep })} />
            : sentence && <p className="filter-sentence" aria-label={ko.filterOp.sentenceLabel}>{sentence}</p>}
          {exportHref && <Link className="btn btn--sm assets__export" href={exportHref}>{ko.exportFiltered}</Link>}
        </div>
      )}

      {/*
        행 선택 · 일괄 처리 막대(S-5 · 13-10 · 13-13). 열쇠는 거르기 조건만 — 거르기를 바꾸면 선택이 풀리고,
        쪽 · 쪽 크기를 바꾸면 같은 표가 다시 그려져 고른 행이 남는다. 처리 뒤 그 쪽이 비어도 결과를 보이도록 표는 늘 둔다
      */}
      <section className="info-card assets__list" aria-labelledby="assets-info-table">
      <header className="info-card__head">
        <h2 id="assets-info-table" className="info-card__title">{ko.infoTable}</h2>
      </header>
      <AssetTable
        key={JSON.stringify({ ...keep, ...statusKeep })}
        rows={rows} locale={locale}
        pickSource={seeHolder ? PICK_ASSIGNABLE : null}
        canExport={canExport(ctx)}
        siteWork={siteWork}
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
    </section>
  )
}
