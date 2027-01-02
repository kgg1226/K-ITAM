import { cache, Fragment, type ReactNode } from 'react'
import { ALL_PORTS, isWidePort } from '@/core/domain/cloud/exposure'
import Link from 'next/link'
import { ListReturnLink } from '@/core/ui/list-return'
import { requireCtx } from '@/core/auth/require-ctx'
import { assetActionsOf, assetDaysOf, vendorNamesOf } from '@/core/slots'
import { Panels } from '@/core/ui/panels'
import { PageHead } from '@/core/ui/page-head'
import { showDate } from '@/core/ui/date'
import { assetEventWork } from '@/core/domain/change-words'
import { WorkTag } from '@/core/ui/work-tag'
import { orNotFound, uuidOr404 } from '@/core/http/page-guard'
import { canDisposeAsset } from '@/core/domain/auth/policy'
import { ManagerHead, ManagerTransferBox } from '@/core/ui/manager'
import { PersonSub } from '@/core/ui/person-sub'
import { cloudText, incidentEventName, incidentTag, domainCheckText, endpointText, managerText, osEditionText, publicText } from '@/core/locales/ko'
import { osView } from '@/core/domain/os-name'
import { autoKeysOf } from '@/core/domain/domain-check'
import { EndpointLine } from '@/core/ui/endpoint-line'
import { securityGrade } from '@/core/domain/security-grade'
import { DaysLeftBare } from '@/core/ui/days-left'
import { common } from '@/core/locales/ko'
import { PICK_ASSIGNABLE, PICK_MANAGER, listOrgOptions } from '@/modules/directory/reads'
import { getAsset, getAssetLife, listSiteWorkVendors } from '../service'
import type { PublicMarkDto } from '../dto'
import { ciaSourceText, daysUntil, warrantyDayClass, loanDueState, vendorSuggestions } from '../rules'
import { isLostConfirmed } from '@/core/domain/asset/rules'
import { kstToday } from '@/core/domain/day'
import { LoanExtend } from './loan-parts'
import { CarryInDialog, CarryOutDialog } from './carry-parts'
import { SiteWorkDialog } from './site-work-form'
import { RecoveryPlanDialog, RecoveryRecords, RecoveryTestDialog } from './recovery-parts'
import { MoreMenu } from '@/core/ui/more-menu'
import { ko } from '../locales/ko'
import { AssetActions } from './asset-actions'
import { AttachmentPanel } from './attachment-panel'
import { AssetLife } from './asset-life'
import { NoReplaceCheck } from './no-replace-check'
import { assetEditHref, assetHref, assetListHref, attrDefsHref, classHref, personHref } from '@/core/ui/links'

/** 오른쪽 이력에 처음 보일 건수(03-decisions 13-37). 더 있으면 "전체 보기" 로 같은 화면에서 펼친다 */
const HISTORY_FIRST = 5

/**
 * 자산 한 건 — 화면과 탭 제목이 같은 요청 안에서 한 번만 조회한다(React `cache`, 13-404 ③ · 리뷰 R-357). 같은 인가(`getAsset` 의
 * 조회 권한)를 통과한 결과의 자산번호만 탭 제목에 쓴다 — 없는 id · 권한 없음은 화면과 같은 404 다
 */
const assetOf = cache(async (id: string) => getAsset(await requireCtx(), id))

/** 브라우저 탭 제목 — 자산번호("NB-2026-0025 · K-ITAM", rulebook 04-ui "브라우저 탭 제목") */
export async function generateMetadata(props: { params: Promise<{ locale: string; id: string }> }) {
  const a = await orNotFound(assetOf(uuidOr404((await props.params).id)))
  return { title: a.assetNo }
}

export default async function AssetDetailPage(props: {
  params: Promise<{ locale: string; id: string }>
  searchParams: Promise<{ history?: string | string[]; extend?: string | string[]; carry?: string | string[]; recovery?: string | string[]; do?: string | string[] }>
}) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const q = await props.searchParams
  const id = uuidOr404((await props.params).id)
  // 없는 id 는 404(리뷰 R-65 가) — 도메인 `NotFound` 가 그대로 나가면 500 이다
  const a = await orNotFound(assetOf(id))
  // `asset` 수정 또는 그 자산의 관리 책임자 — 서버가 그 자산으로 판정했다(07-permissions, 단계 U-5b)
  const canWrite = a.can.write
  // 폐기한 자산 — 저장이 거절되는 버튼(수정 · 번호 수정 · 분류 변경 · 반입)과 반출 · 실사 미확인 표시를 그리지 않는다. 구매 정보 입력과
  // 첨부 업로드는 `canWrite` 그대로(screens/lifecycle 2027-01-01 "폐기한 자산의 상세", 13-428 · 리뷰 R-385)
  const live = a.opStatus !== 'DISPOSED'
  const canEdit = canWrite && live
  // 사람 칸은 검색형 사람 선택(13-362 · 리뷰 R-280) — 임직원 전원 · 서약 없는 사람 목록을 싣지 않는다(후보 api 가 권한대로 준다)
  const [orgs, life, days] = await Promise.all([
    // 공용 배정의 사용 조직(03-flows 6 "공용 배정" · R-273) — 보조저장매체는 공용으로 두지 않는다
    canWrite && !a.removable ? listOrgOptions(ctx) : Promise.resolve([]),
    getAssetLife(ctx, id),
    assetDaysOf(ctx, id),
  ])
  const managerApi = `/api/lifecycle/assets/${a.id}/manager`
  const base = assetHref(locale, a.id)
  // 수정 화면의 그 칸으로 가는 링크 — 번호 · 분류는 지금처럼 수정 화면에서 고친다(03-decisions 13-38 · 6-1)
  const editHref = `${base}/edit`
  // 이력은 읽은 만큼(지금 상한) 가운데 최근 5건, `?history=all` 이면 모두(13-37)
  const allHistory = q.history === 'all'
  const events = allHistory ? a.events : a.events.slice(0, HISTORY_FIRST)
  const moreHistory = a.events.length > HISTORY_FIRST

  // 폐기는 시스템 운영자만 — 권한이 없으면 버튼 자체를 주지 않는다.
  const allowed = a.allowed.filter((x) => x !== 'DISPOSE' || canDisposeAsset(ctx))
  // 위 층 모듈의 동작(분실 신고 등). core 가 모아 준다 — 이 화면은 그 모듈을 모른다(rulebook 04-ui).
  // 사용자가 이 사람에게 숨김이면 id 도 오지 않는다(05-questions U4-3) — 그때는 남의 자산이므로 비어 있는 것으로 넘긴다.
  const extra = assetActionsOf(ctx, { id: a.id, holderId: a.holderId ?? null, opStatus: a.opStatus, incidentStatus: a.incidentStatus })
  const grade = securityGrade(a.cia.c, a.cia.i, a.cia.a)
  // 보조저장매체 대여(screens "자산 상세" 2026-12-17, 03-flows 28) — 메타 줄 · ⋯ "대여 연장" · 30일 안 · 지남이면 메타 줄 끝 "연장"
  const today = kstToday()
  // 분실로 확정한 자산(13-461 · 리뷰 R-428) — 기기가 있어야 하는 동작(대여 연장 · 반입 기록 · 반입 연장)을 숨기고, 날짜는 회색으로만 보인다
  const lost = isLostConfirmed(a)
  const loanState = a.loan ? loanDueState(a.loan.dueAt, today) : null
  const canExtend = canWrite && a.loan !== null && !lost
  // 기기 반출입(screens "자산 상세" 2026-12-17, 03-flows 29) — 반출 중이 아니면 ⋯ "반출 기록"(분실 · 폐기 자산은 없음), 반출 중이면 같은 자리가
  // "반입 기록" 이 되고 "반입 연장" 이 더해진다. 창은 주소 `?carry=out|in|extend` 로 열린다
  const carry = live ? a.carry : null
  const carryState = carry ? loanDueState(carry.dueAt, today) : null
  const canCarryOut = canWrite && !carry && a.opStatus !== 'DISPOSED' && a.incidentStatus !== 'LOST'
  const canCarryIn = canWrite && carry !== null && !lost
  const carryQ = typeof q.carry === 'string' ? q.carry : ''
  // 핵심 자산 복구 계획(03-flows 40 · R-256) — 구획 ⋯ 는 고칠 수 있는 사람에게만, 테스트 기록은 계획이 있을 때만. 창은 `?recovery=plan|test`
  const rec = a.recovery
  const recQ = typeof q.recovery === 'string' ? q.recovery : ''
  const recMore = rec?.can
    ? [{ label: ko.recovery.editMenu, href: `${base}?recovery=plan` }, ...(rec.rto ? [{ label: ko.recovery.testMenu, href: `${base}?recovery=test` }] : [])]
    : []
  // 서버 · 네트워크 작업 기록(03-flows 45 · R-276) — 대상 자산에 고칠 수 있는 사람만 ⋯ "작업 기록". 창은 `?do=site-work`
  const siteOpen = a.siteWork && q.do === 'site-work'
  const siteVendors = siteOpen ? vendorSuggestions(await vendorNamesOf(ctx), await listSiteWorkVendors(ctx)) : []
  const more = [
    ...(canExtend ? [{ label: ko.loan.extend, href: `${base}?extend=1` }] : []),
    ...(canCarryOut ? [{ label: ko.carry.out, href: `${base}?carry=out` }] : []),
    ...(canCarryIn ? [{ label: ko.carry.in, href: `${base}?carry=in` }, { label: ko.carry.extend, href: `${base}?carry=extend` }] : []),
    ...(a.siteWork ? [{ label: ko.siteWork.menu, href: `${base}?do=site-work` }] : []),
    ...extra.map((x) => ({ label: x.label, href: `/${locale}${x.href}` })),
  ]
  const warrantyDays = daysUntil(a.warrantyUntil)

  return (
    <section className="asset-page">
      <nav className="asset-page__crumb" aria-label={ko.back}>
        {/* 같은 탭에서 마지막으로 본 자산 목록(필터 · 페이지 · 건수)으로 — 본 적이 없으면 기본 목록(13-439 · 리뷰 R-400) */}
        <ListReturnLink list="assets" path={assetListHref(locale)}>{ko.back}</ListReturnLink>
      </nav>
      {/* 시안 v1.6 AssetDetail — 머리 위 한 줄에 분류 경로(step-U U-12j) */}
      {a.classPath && <p className="asset-page__path">{a.classPath}</p>}
      <PageHead
        // 제목은 자산번호 하나 — 상태 꼬리표는 아래 줄(제목 글자를 자산번호로 두어 읽기 · 찾기가 흔들리지 않게)
        title={a.assetNo}
        // 아래 줄 — "이름 · 모델" + 상태(시안). 사용자 · 관리 책임자는 아래 요약 카드로 옮겼다(인포그래픽형, 리뷰 R-153)
        desc={
          <>
            {[a.name, a.model].filter(Boolean).join(' · ')}
            <span className={`chip chip--${a.opStatus.toLowerCase()}`}>{ko.opStatus[a.opStatus]}</span>
            {a.incidentStatus !== 'NONE' && (
              <span className={`chip chip--${a.incidentStatus.toLowerCase()}`}>
                {/* 분실은 상태 말, 다른 종류는 "사고 · 악성코드"(13-286 ②) */}
                {incidentTag(a.incidentStatus, a.incidentKind)}
              </span>
            )}
            {live && a.auditUnchecked && <span className="tag">{ko.auditTag}</span>}
            {/* 반출 태그(13-256 ②) — "반출 중" 무채색, 반입 예정일이 지나면 "반입 지연" 주황 */}
            {carry && !lost && <span className={`tag${carry.tag === 'LATE' ? ' tag--late' : ''}`}>{carry.tag === 'LATE' ? ko.carry.tagLate : ko.carry.tagOut}</span>}
            {/* 목록에 없음(13-280 ④) — 목록 행과 같은 주황 태그. 폐기는 기존 폐기 흐름 */}
            {a.cloudMissing && a.opStatus !== 'DISPOSED' && <span className="tag tag--late">{cloudText.tagMissing}</span>}
            {/* 외부 공개(03-flows 42 · 13-319 ①) — 목록 행과 같은 태그. 공인 IP 만 있고 판정이 아니면 태그 없음(근거 줄만) */}
            {a.publicMark?.exposed && (
              <span className={`tag${a.publicMark.wide ? ' tag--late' : ''}`} title={publicText.why[a.publicMark.why]}>{publicText.tag}</span>
            )}
            {/* 약한 설정(03-flows 26 · 13-320 ① · R-272) — 목록 행과 같은 주황 태그 하나, title 에 약한 값 */}
            {a.weakTitle && <span className="tag tag--late" title={a.weakTitle}>{ko.wireless.tag}</span>}
            {/* 인터넷 통제(03-flows 26 · R-274) — 목록 행과 같은 태그 */}
            {a.internetTag && <span className={`tag${a.internetTag.issue ? ' tag--late' : ''}`} title={a.internetTag.title}>{ko.internet.tag}</span>}
            {/* 시안의 "번호 수정" — 제목은 자산번호 글자 그대로 두고(읽기 · 찾기) 아래 줄 끝에 둔다 */}
            {canEdit && <Link className="btn btn--sm asset-page__head-link" href={`${editHref}#assetNo`}>{ko.editAssetNo}</Link>}
          </>
        }
        primary={canEdit ? <Link className="btn btn--primary" href={assetEditHref(locale, a.id)}>{ko.edit}</Link> : undefined}
        // 위 층 모듈의 동작(분실 신고 등)은 더 보기에 — 주 버튼은 수정 하나다(03-decisions S-2)
        more={more}
      />

      {a.loan && loanState && (
        // 창(dialog)을 품으므로 <p> 가 아니라 <div> — 문단 안에 제목 · 폼을 둘 수 없다
        <div className={`loan-meta${lost ? ' loan-meta--lost' : ''}`}>
          <span className="num">{ko.loan.metaDue(showDate(a.loan.dueAt))}</span>
          {a.loan.extendCount > 0 && <span>{ko.loan.metaCount(a.loan.extendCount)}</span>}
          {!lost && loanState.tone === 'soon' && <span className="num">{ko.loan.metaLeft(loanState.days)}</span>}
          {!lost && loanState.tone === 'past' && <span className="num loan-meta__past">{ko.loan.metaPast(-loanState.days)}</span>}
          {canExtend && (
            <LoanExtend
              url={`/api/lifecycle/assets/${a.id}/loan-extend`} dueAt={a.loan.dueAt} today={today} title={ko.loan.extend}
              button={loanState.tone ? ko.loan.extendShort : undefined} openAtStart={q.extend === '1'}
            />
          )}
        </div>
      )}

      {carry && carryState && (
        // 반입 예정 메타 줄 — 대여 메타 줄과 같은 꼴(screens "자산 상세" 2026-12-17 기기 반출입)
        // 앞에 반출일(03-decisions 13-263 ③ · 리뷰 R-205) — 기록한 반출일을 화면에서 확인한다(반출입 대장 증적)
        <div className={`loan-meta${lost ? ' loan-meta--lost' : ''}`}>
          <span className="num">{ko.carry.metaOut(showDate(carry.outAt))}</span>
          <span className="num">{ko.carry.metaDue(showDate(carry.dueAt))}</span>
          {carry.extendCount > 0 && <span>{ko.loan.metaCount(carry.extendCount)}</span>}
          {!lost && carryState.tone === 'soon' && <span className="num">{ko.loan.metaLeft(carryState.days)}</span>}
          {!lost && carryState.tone === 'past' && <span className="num loan-meta__past">{ko.loan.metaPast(-carryState.days)}</span>}
          {canCarryIn && (
            <LoanExtend
              url={`/api/lifecycle/assets/${a.id}/carry-extend`} dueAt={carry.dueAt} today={today} title={ko.carry.extend}
              button={carryState.tone ? ko.carry.extendShort : undefined} openAtStart={carryQ === 'extend'}
              words={{ nowDue: ko.carry.nowDue, newDue: ko.carry.newDue, dueMissing: ko.carryDueMissing }}
            />
          )}
        </div>
      )}
      {canCarryOut && carryQ === 'out' && <CarryOutDialog assetId={a.id} pickSource={PICK_ASSIGNABLE} today={today} openAtStart />}
      {siteOpen && (
        <SiteWorkDialog ids={[a.id]} pickSource={PICK_ASSIGNABLE}
          me={ctx.personId} vendors={siteVendors} today={today} openAtStart />
      )}
      {canCarryIn && carry && carryQ === 'in' && <CarryInDialog assetId={a.id} outAt={carry.outAt} today={today} openAtStart />}

      <ManagerTransferBox base={managerApi} view={a} body={ko.assetTransferBody} />

      {canWrite && allowed.length > 0 && (
        <AssetActions
          assetId={a.id}
          assetNo={a.assetNo}
          serial={'serial' in a ? a.serial ?? null : null}
          allowed={allowed}
          pickSource={`/api/lifecycle/assets/${a.id}/pick?pick=assignable` /* 서약 안내는 그 자산 기준(13-364) */}
          hasHolder={Boolean(a.holderId) || ('sharedOrgName' in a && Boolean(a.sharedOrgName))}
          returned={a.repairAfterReturn}
          orgs={orgs}
          removable={a.removable}
          today={today}
        />
      )}

      {/*
        요약 카드 줄(시안 AssetDetailInfo, 리뷰 R-153) — 사용자 · 관리 책임자 · 보안 등급 · 무상 수리 만료. 사용자 이름이 공개 범위로 숨김이면
        카드째 없다(07-permissions — 없는 것 "—" 과 숨긴 것을 가른다). 빠진 카드의 자리는 남은 카드가 나눈다(README 공통 판단 3과 같은 원칙)
      */}
      <section className="asset-kpis" aria-label={ko.kpiLabel}>
        {'holderName' in a && (
          <section className="asset-kpi" aria-labelledby="kpi-holder">
            <h2 className="asset-kpi__title" id="kpi-holder">{ko.colHolder}</h2>
            <p className="asset-kpi__big" title={a.holderId && a.holderName ? a.holderName : a.sharedOrgName ? ko.sharedHolder : a.holderName ?? undefined}>
              {a.holderId && a.holderName ? <Link href={personHref(locale, a.holderId)}>{a.holderName}</Link>
                : a.sharedOrgName ? ko.sharedHolder
                : a.holderName ?? <span className="asset-kpi__none">—</span>}
            </p>
            {/* 공용(03-flows 6 "공용 배정" · R-273) — 큰 글씨 "공용", 그 아래 사용 조직 */}
            {!a.holderId && a.sharedOrgName && <p className="asset-kpi__sub">{a.sharedOrgName}</p>}
            {/* 같은 이름일 때만 "조직 · 직책"(리뷰 R-57) — 서버가 판정해 실었다 */}
            {a.holderSub && <p className="asset-kpi__sub"><PersonSub {...a.holderSub} locale={locale} /></p>}
          </section>
        )}
        {(a.manager !== undefined || a.can.assignManager) && (
          <section className="asset-kpi" aria-labelledby="kpi-manager">
            <h2 className="asset-kpi__title" id="kpi-manager">{managerText.label}</h2>
            {/* 03-flows 21 — 변경은 최고 관리자에게만. 없으면 "없음"(주황) + "관리 책임자 지정"(지정 권한이 있을 때만, README "자산 상세") */}
            <ManagerHead base={managerApi} view={a} pickSource={a.can.assignManager ? PICK_MANAGER : null} locale={locale} card />
          </section>
        )}
        <section className="asset-kpi" aria-labelledby="kpi-grade">
          <h2 className="asset-kpi__title" id="kpi-grade">{ko.detailCia}</h2>
          <p className="asset-kpi__big" title={common.securityGrade(grade)}>{common.securityGrade(grade)}</p>
          {/* 게이지 8px(03-decisions 13-251 보충 — 칸을 없앰). 1등급(가장 높음)이 가득, 채움 = (4 − 등급) ÷ 3. 같은 값을 글자로도 준다 */}
          <div className="asset-kpi__grade" role="img" aria-label={ko.gradeBar(grade)}>
            <span style={{ width: `${((4 - grade) / 3) * 100}%` }} />
          </div>
          <p className="asset-kpi__sub">{ciaSourceText(a)}</p>
        </section>
        <section className="asset-kpi" aria-labelledby="kpi-warranty">
          <h2 className="asset-kpi__title" id="kpi-warranty">{ko.fieldWarranty}</h2>
          <p className="asset-kpi__big tnum" title={a.warrantyUntil ? showDate(a.warrantyUntil) : undefined}>{a.warrantyUntil ? showDate(a.warrantyUntil) : <span className="asset-kpi__none">—</span>}</p>
          {warrantyDays !== null && (
            // 분실로 확정한 자산은 잔여일을 회색(`d0` = --tx3)으로만(13-461 · 리뷰 R-428)
            <p className={`asset-kpi__sub dday ${lost ? 'd0' : warrantyDayClass(warrantyDays)}`}>
              <DaysLeftBare event={common.dayEvent.expire} days={warrantyDays} />
            </p>
          )}
        </section>
      </section>

      {rec && (
        <section className="info-card asset-recovery" aria-labelledby="asset-recovery-title">
          <div className="asset-page__card-head asset-recovery__head">
            <h2 className="info-card__title" id="asset-recovery-title">{ko.recovery.title}</h2>
            {!rec.rto && <span className="tag tag--caution">{ko.recovery.tagNone}</span>}
            {recMore.length > 0 && <span className="asset-recovery__more"><MoreMenu items={recMore} label={`${ko.recovery.title} ${common.more}`} /></span>}
          </div>
          <dl className="asset-basic__dl asset-recovery__dl">
            <dt title={ko.recovery.goalTitle}>{ko.recovery.goal}</dt>
            <dd>{rec.goal ?? '—'}</dd>
            <dt>{ko.recovery.alternative}</dt>
            <dd>{rec.alternative ?? '—'}</dd>
            <dt>{ko.recovery.owner}</dt>
            <dd>
              {rec.owner ? rec.owner.name : '—'}
              {rec.owner?.left && <span className="tag tag--caution asset-recovery__tag">{ko.recovery.ownerLeft}</span>}
            </dd>
            <dt>{ko.recovery.doc}</dt>
            <dd>{rec.doc ? <a className="tnum" href={`/api/attachments/${rec.doc.id}`} download>{showDate(rec.doc.at)}</a> : '—'}</dd>
            <dt>{ko.recovery.lastTest}</dt>
            <dd>
              {rec.last
                ? (
                  <>
                    <span className={`tnum${rec.last.stale ? ' asset-recovery__warn' : ''}`}>{showDate(rec.last.testedOn)}</span>
                    {' · '}
                    <span className={`tnum${rec.last.over ? ' asset-recovery__warn' : ''}`} title={rec.last.over ? ko.recovery.overTitle : undefined}>{rec.last.took}</span>
                    {rec.tests.length > 1 && <> {' · '}<RecoveryRecords tests={rec.tests} /></>}
                  </>
                )
                : <span className="asset-recovery__none">{ko.recovery.none}</span>}
            </dd>
            {rec.backup && (
              <>
                <dt>{ko.recovery.lastBackup}</dt>
                <dd title={ko.recovery.backupSource(showDate(rec.backup.fetchedAt, { time: true }))}>
                  {rec.backup.at
                    ? <span className={`tnum${rec.backup.over ? ' asset-recovery__warn' : ''}`}>{showDate(rec.backup.at, { time: true })}</span>
                    : <span className="asset-recovery__none">{ko.recovery.none}</span>}
                </dd>
              </>
            )}
          </dl>
        </section>
      )}
      {rec?.can && recQ === 'plan' && (
        <RecoveryPlanDialog
          assetId={a.id} openAtStart
          plan={{ version: rec.version, rto: rec.rto, rpo: rec.rpo, alternative: rec.alternative, ownerId: rec.ownerId, docId: rec.doc?.id ?? null }}
          pickSource={PICK_ASSIGNABLE} docs={rec.docChoices}
          owner={rec.ownerId && rec.owner ? { id: rec.ownerId, name: rec.owner.name, orgName: null, status: rec.owner.left ? 'LEFT' : 'ACTIVE' } : null}
        />
      )}
      {rec?.can && rec.rto && recQ === 'test' && <RecoveryTestDialog assetId={a.id} rto={rec.rto} today={today} openAtStart />}

      <div className="asset-page__layout">
        {/*
          라이프사이클(03-decisions 13-252 · 리뷰 R-190) — 예전 "끝나는 날"(13-97) 자리 · 폭. 지난 기간은 상태 구간 띠, 오늘 뒤는 남은 기간 선과
          끝나는 날 ◆. 취득일 · 보안 지원 종료는 위 층 모듈이 core 창구로 준다(`assetDaysOf`)
        */}
        <AssetLife
          life={life} days={days} warrantyUntil={a.warrantyUntil} eolUntil={a.eolUntil}
          lostLabel={ko.incidentStatus.LOST!} disposedLabel={ko.opStatus.DISPOSED!}
        >
          <NoReplaceCheck assetId={a.id} version={a.version} checked={a.noReplace} canEdit={canWrite && a.opStatus !== 'DISPOSED'} />
        </AssetLife>

        <section className="info-card asset-basic" aria-labelledby="asset-basic-title">
          <h2 className="info-card__title" id="asset-basic-title">{ko.detailBasic}</h2>
          <dl className="asset-basic__dl">
            <dt>{ko.fieldClass}</dt>
            <dd>
              {a.classId && a.classPath ? <Link href={classHref(locale, a.classId)}>{a.classPath}</Link> : (a.classPath || '—')}
              {canEdit && <Link className="asset-page__inline-link" href={`${editHref}#class`}>{ko.changeClass}</Link>}
            </dd>
            <dt>{ko.fieldModel}</dt><dd>{a.model ?? '—'}</dd>
            {/* 숨긴 정보는 칸이 오지 않는다 — 줄째 그리지 않는다. "—" 는 값이 없다는 뜻이라 섞지 않는다(07-permissions) */}
            {'serial' in a && <><dt>{ko.fieldSerial}</dt><dd className="mono">{a.serial ?? '—'}</dd></>}
            <dt>{ko.fieldOsProduct}</dt>
            <dd>{(() => {
              // 릴리스를 앞세우고 에디션은 이름 아래 보조 글자(screens/eol "OS 표기", 13-417 ③). 해석할 수 없으면 입력한 값 그대로
              const v = osView(a.osProduct, a.osRelease, a.osEdition)
              if (!v.name) return '—'
              return <>{v.name}{v.edition && <span className="asset-page__os-edition">{osEditionText[v.edition]}</span>}</>
            })()}</dd>
            {/*
              OS 상세 버전(screens/lifecycle "OS 상세 버전", 13-444 · R-414) — 값 한 줄, 기록일 한 줄로 늘 두 줄. 값이 없으면 줄이 없다.
              "자동" 은 값이 마지막으로 수집한 값과 같을 때만
            */}
            {a.osDetail && (
              <>
                <dt>{ko.fieldOsDetail}</dt>
                <dd className="asset-page__os-detail">
                  <span className="num">{a.osDetail}</span>
                  {a.osDetailAt && (
                    <span className="asset-page__os-detail-at">
                      <span className="num">{ko.osDetailRecorded(showDate(a.osDetailAt))}</span>
                      {a.osDetailAuto && <span className="tag tag--quiet" title={endpointText.lastCollected(showDate(a.osDetailAuto))}>{ko.osDetailAuto}</span>}
                    </span>
                  )}
                </dd>
              </>
            )}
            {/* PC 보안 상태(13-278 ④) — 연동했고 수집 기록이 있을 때만. 연동 안 한 설치처 · 대상이 아닌 자산은 줄이 없다 */}
            {a.security && <><dt>{endpointText.label}</dt><dd><EndpointLine s={a.security} /></dd></>}
          </dl>
        </section>
      </div>

      {/*
        상세 정보 · 구매 정보(cost 조각) · 첨부 — 한 상자의 구획(13-63 원칙 ④, 리뷰 R-47). 구매가 · 취득일은 cost(층 2)가 그리는 조각이라
        기본 정보 카드로 옮기지 않는다(04-architecture)
      */}
      <section className="info-card info-box asset-page__more" aria-label={ko.detailInfoLabel}>
        {((a.attrs && a.attrDefs.length > 0) || a.publicMark) && (
          <div className="card">
            <div className="asset-page__card-head">
              <h2>{ko.detailAttrsTitle}</h2>
              <span className="asset-page__card-help">{ko.attrsHelp}</span>
              <Link className="asset-page__card-link" href={attrDefsHref(locale, { classId: a.classId })}>{ko.attrsManage}</Link>
              {/* 도메인 · 인증서 자동 확인(03-flows 33 · R-237) — 켠 자산만, 마지막 확인일 */}
              {a.domainCheck?.auto && (
                <span
                  className="asset-page__auto-check"
                  title={a.domainCheck.rdap === false ? domainCheckText.noRdap : domainCheckText.sourceTitle(a.domainCheck.checkedAt ? showDate(a.domainCheck.checkedAt, { time: true }) : null)}
                >
                  {a.domainCheck.checkedDay ? domainCheckText.checked(showDate(a.domainCheck.checkedDay)) : domainCheckText.notYet}
                </span>
              )}
            </div>
            <dl>
              {(a.attrs ? a.attrDefs : []).map((d) => (
                // dt·dd 두 칸을 묶으므로 Fragment 에 key 를 준다. <> 에는 key 를 줄 수 없다.
                <Fragment key={d.key}>
                  <dt>{d.label}</dt>
                  {/* 옛 설치 위치 글(13-316 ③ 보완, 리뷰 R-268) — 위치로 묶이지 않아 위치 미지정인 자산만 title 로 */}
                  <dd title={d.key === 'install_location' && a.installLocationLegacy ? a.installLocationLegacy : d.key === 'last_inspected' ? ko.inspect.sourceTitle : undefined}>
                    {/* 마지막 점검일은 자동값 — 날짜 꼴 yyyy/mm/dd(기준 그림 protective-equipment-1222) */}
                    {d.key === 'last_inspected' ? showDate(typeof a.attrs?.[d.key] === 'string' ? a.attrs[d.key] as string : null) : a.weakKeys?.includes(d.key)
                        // 약한 값 자체를 주황 글자로 — 태그 없음(03-flows 26 · 13-320 ①, 디자인 합의 wireless-survey 6절)
                        ? <span className="asset-page__weak">{formatAttr(a.attrs?.[d.key])}</span>
                        : formatAttr(a.attrs?.[d.key])}
                    {d.inherited && <span className="tag">{ko.inheritedTag}</span>}
                    {/* 보호설비 점검 기한 지남(03-flows 26 · 13-317 · 리뷰 R-269) — 마지막 점검일 옆 주황 */}
                    {d.key === 'last_inspected' && a.inspectOverdueDays !== undefined && (
                      <span className="tag tag--late">{ko.inspect.overdue(a.inspectOverdueDays)}</span>
                    )}
                    {/* 자동으로 읽는 칸에만 — 사흘 이상 실패(7일 넘으면 주황) */}
                    {a.domainCheck?.fail && autoKeysOf(a.domainCheck).includes(d.key) && (
                      <span className={a.domainCheck.fail.warn ? 'tag tag--late' : 'tag'} title={domainCheckText.failTitle(a.domainCheck.fail.lastOkDay ? showDate(a.domainCheck.fail.lastOkDay) : null)}>
                        {domainCheckText.fail(a.domainCheck.fail.days)}
                      </span>
                    )}
                  </dd>
                </Fragment>
              ))}
              {/* 외부 공개 근거 줄(03-flows 42 · 13-319 ③) — 자동값, 입력 칸 없음 */}
              {a.publicMark && <PublicMarkLine mark={a.publicMark} />}
            </dl>
          </div>
        )}

        {/* 위 층 모듈의 칸(예: 구매 정보)은 조각으로 받는다(04-architecture) */}
        <Panels ctx={ctx} place="asset.detail" locale={locale} subjectId={a.id} />

        <AttachmentPanel target={{ assetId: a.id }} canWriteAsset={canWrite} />
      </section>

      {/*
        변경 이력 — 가로 타임라인(시안), 최근 순. 처음 5건, 더 있으면 "전체 보기"(`?history=all`, 03-decisions 13-37 — 시안 README 의
        "최근 세 건" 보다 앞선 결정을 따른다). 좁은 화면 · 전체 보기에서는 칸이 줄을 바꾼다
      */}
      <section className="info-card asset-page__history" aria-labelledby="asset-history-title">
        <div className="info-card__head">
          <h2 className="info-card__title" id="asset-history-title">{ko.detailEvents}</h2>
          <span className="asset-page__card-help">{ko.historyRecent}</span>
          {/* 주소를 바꾸는 링크라 자바스크립트 없이 펼치고 접는다. 다른 칸은 주소에 없으므로 그대로다 */}
          {moreHistory && (
            <Link className="btn btn--sm asset-page__card-btn" href={allHistory ? base : `${base}?history=all`} scroll={false}>
              {allHistory ? ko.historyFold : ko.historyAll}
            </Link>
          )}
        </div>
        {events.length === 0 ? <p className="info-card__empty">{ko.historyEmpty}</p> : (
          <ol className="asset-history">
            {events.map((e) => (
              <li key={e.id}>
                {/*
                  작업명 꼬리표(03-decisions 13-101, 리뷰 R-44) — 변경 이력과 같은 열 가지 · 같은 묶음 색. 종류의 고유한 말(회수 접수 · 수리 입고 …)은
                  꼬리표 뒤에 이어 적는다. 작업명만으로 충분한 종류(등록 · 할당 · 폐기)는 꼬리표만
                */}
                <p className="asset-history__head">
                  <span className="asset-history__what">
                    <WorkTag work={assetEventWork(e.type).work} />
                    {(incidentEventName(e.type, e.incidentKind) ?? assetEventWork(e.type).detail) && (
                      <strong>{incidentEventName(e.type, e.incidentKind) ?? assetEventWork(e.type).detail}</strong>
                    )}
                    {/* 대여 연장 — "앞 날짜 → 새 날짜 · 사유"(screens "자산 상세" 2026-12-17) */}
                    {e.loanExtend && (
                      <span className="asset-history__loan">
                        <span className="num">{ko.loan.history(showDate(e.loanExtend.from ?? ''), showDate(e.loanExtend.to ?? ''))}</span>
                        {e.loanExtend.reason && <span>{e.loanExtend.reason}</span>}
                      </span>
                    )}
                    {/* 반입 연장 — 대여 연장과 같은 꼴 */}
                    {e.carryExtend && (
                      <span className="asset-history__loan">
                        <span className="num">{ko.loan.history(showDate(e.carryExtend.from ?? ''), showDate(e.carryExtend.to ?? ''))}</span>
                        {e.carryExtend.reason && <span>{e.carryExtend.reason}</span>}
                      </span>
                    )}
                    {/* 반출 — "수리 맡김 · 승인 이름 · 반입 예정 날짜"(기타면 메모를 사유 뒤에) */}
                    {e.carryOut && (
                      <span className="asset-history__loan">
                        {e.carryOut.reason && <span>{ko.carryReason[e.carryOut.reason] ?? e.carryOut.reason}</span>}
                        {e.carryOut.memo && <span>{e.carryOut.memo}</span>}
                        {e.carryOut.approver && <span>{ko.carry.historyApprover(e.carryOut.approver)}</span>}
                        {e.carryOut.dueAt && <span className="num">{ko.carry.historyDue(showDate(e.carryOut.dueAt))}</span>}
                      </span>
                    )}
                    {/* 보안 상태 수집 — "OS 이전 → 새 · 암호화 이전 → 새"(03-flows 6 `ENDPOINT_SYNC`) */}
                    {e.endpointSync && (
                      <span className="asset-history__loan">
                        {e.endpointSync.os && <span className="num">{endpointText.historyOs(e.endpointSync.os.from, e.endpointSync.os.to)}</span>}
                        {e.endpointSync.enc && <span>{endpointText.historyEnc(endpointText.enc[String(e.endpointSync.enc.from)]!, endpointText.enc[String(e.endpointSync.enc.to)]!)}</span>}
                      </span>
                    )}
                    {/* OS 상세 버전 이전 → 새(screens/lifecycle "OS 상세 버전") — 직접 수정 · CSV · 수집이 같은 줄 */}
                    {e.osDetail && <span className="asset-history__loan"><span className="num">{ko.historyOsDetail(e.osDetail.from, e.osDetail.to)}</span></span>}
                    {/* 작업 기록 — "부품 교체 · 외부 업체 · 승인 이름", 업체 · 작업자 이름 · 내용은 title(03-flows 45 "표시") */}
                    {e.siteWork && (
                      <span className="asset-history__loan" title={e.siteWork.title || undefined}>
                        <span>{ko.siteWorkKind[e.siteWork.kind] ?? e.siteWork.kind}</span>
                        <span>{ko.siteWork.historyWorker[e.siteWork.worker]}</span>
                        {e.siteWork.approver && <span>{ko.siteWork.historyApprover(e.siteWork.approver)}</span>}
                      </span>
                    )}
                    {e.carryIn?.inAt && (
                      <span className="asset-history__loan"><span className="num">{showDate(e.carryIn.inAt)}</span></span>
                    )}
                  </span>
                </p>
                <p className="asset-history__actor">
                  {/* 수행자 이름 → 임직원 상세(이어진 사람이 있을 때, 03-decisions 13-51) */}
                  {e.actorPersonId ? <Link href={personHref(locale, e.actorPersonId)}>{e.actor}</Link> : e.actor}
                  {/* 같은 이름일 때만 "조직 · 직책"(리뷰 R-57) — 이어진 임직원이 있는 수행자만 */}
                  {e.actorSub && <PersonSub {...e.actorSub} locale={locale} />}
                  {e.byManager && <span className="tag tag--quiet">{managerText.byManagerTag}</span>}
                </p>
                <p className="asset-history__source">
                  <span className="num asset-history__at">{showDate(e.at)}</span>
                  {' · '}
                  {/* 출처 코드(ui · csv …)는 화면의 말로(06-glossary "문자열 칸의 값", 리뷰 R-44) */}
                  {Object.hasOwn(ko.eventSource, e.source) ? ko.eventSource[e.source] : e.source}
                  {e.path && <small className="changes__path">{e.path}</small>}
                </p>
              </li>
            ))}
          </ol>
        )}
      </section>
    </section>
  )
}

/** 만료일 한 칸. 날짜 아래에 남은 날("만료 31일 전", 13-104)을 작게 붙인다. */
function formatAttr(v: unknown): string {
  if (v === undefined || v === null || v === '') return '—'
  if (typeof v === 'boolean') return v ? ko.attrYes : ko.attrNo
  return String(v)
}


/**
 * 외부 공개 근거 줄(screens 자산 상세 2026-12-24 · 03-flows 42). "외부 공개 — 203.0.113.10 · 443, 22 모든 주소 허용 · 2026/12/20 확인".
 * 관리 · DB 포트만 주황. 판정이 아니고 공인 IP 만 있으면 "공인 IP — … · 모든 주소 허용 규칙 없음". 출처는 `title`
 */
function PublicMarkLine({ mark }: { mark: PublicMarkDto }) {
  const day = publicText.checked(showDate(mark.at, { time: false }))
  const source = mark.why === 'CONFIRMED' ? publicText.sourceConfirmed : publicText.sourceCloud(showDate(mark.at, { time: true }))
  const ports = mark.ports.map((p, i) => (
    <Fragment key={p}>
      {i > 0 && ', '}
      {isWidePort(p) ? <span className="is-warn">{p === ALL_PORTS ? publicText.allPorts : p}</span> : (p === ALL_PORTS ? publicText.allPorts : p)}
    </Fragment>
  ))
  const parts: ReactNode[] = []
  if (mark.address) parts.push(<span key="ip" className="tnum">{mark.address}</span>)
  if (mark.why !== 'CONFIRMED') {
    parts.push(mark.ports.length > 0 ? <span key="ports">{ports} {publicText.openWord}</span> : <span key="ports">{publicText.noOpen}</span>)
  }
  parts.push(<span key="day">{day}</span>)
  return (
    <>
      <dt>{mark.exposed ? publicText.line : publicText.linePublicIp}</dt>
      <dd className="asset-page__public" title={source}>
        {parts.map((p, i) => <Fragment key={i}>{i > 0 && ' · '}{p}</Fragment>)}
      </dd>
    </>
  )
}
