import { Fragment } from 'react'
import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { assetActionsOf } from '@/core/slots'
import { Panels } from '@/core/ui/panels'
import { PageHead } from '@/core/ui/page-head'
import { showDate } from '@/core/ui/date'
import { assetEventWork } from '@/core/domain/change-words'
import { WorkTag } from '@/core/ui/work-tag'
import { orNotFound, uuidOr404 } from '@/core/http/page-guard'
import { canDisposeAsset } from '@/core/domain/auth/policy'
import { ManagerHead, ManagerTransferBox } from '@/core/ui/manager'
import { PersonSub } from '@/core/ui/person-sub'
import { managerText } from '@/core/locales/ko'
import { securityGrade } from '@/core/domain/security-grade'
import { GradeTag } from '@/core/ui/grade-tag'
import { listAssignablePeople } from '@/modules/directory/reads'
import { getAsset, listAssetManagerCandidates } from '../service'
import { ciaSourceText } from '../rules'
import { ko } from '../locales/ko'
import { AssetActions } from './asset-actions'
import { AttachmentPanel } from './attachment-panel'
import { EndDateRow, EndDay } from './end-date-row'
import { NoReplaceCheck } from './no-replace-check'
import { assetEditHref, assetHref, assetListHref, classHref, personHref } from '@/core/ui/links'

/** 오른쪽 이력에 처음 보일 건수(03-decisions 13-37). 더 있으면 "전체 보기" 로 같은 화면에서 펼친다 */
const HISTORY_FIRST = 5

export default async function AssetDetailPage(props: {
  params: Promise<{ locale: string; id: string }>
  searchParams: Promise<{ history?: string | string[] }>
}) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const q = await props.searchParams
  const id = uuidOr404((await props.params).id)
  // 없는 id 는 404(리뷰 R-65 가) — 도메인 `NotFound` 가 그대로 나가면 500 이다
  const a = await orNotFound(getAsset(ctx, id))
  // `asset` 수정 또는 그 자산의 관리 책임자 — 서버가 그 자산으로 판정했다(07-permissions, 단계 U-5b)
  const canWrite = a.can.write
  const [people, candidates] = await Promise.all([
    canWrite ? listAssignablePeople(ctx) : Promise.resolve([]),
    a.can.assignManager ? listAssetManagerCandidates(ctx) : Promise.resolve(null),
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

  return (
    <section className="asset-page">
      <nav className="asset-page__crumb" aria-label={ko.back}>
        <Link href={assetListHref(locale)}>{ko.back}</Link>
      </nav>
      {/* 시안 v1.6 AssetDetail — 머리 위 한 줄에 분류 경로(step-U U-12j) */}
      {a.classPath && <p className="asset-page__path">{a.classPath}</p>}
      <PageHead
        // 제목은 자산번호 하나 — 상태 꼬리표는 아래 줄(제목 글자를 자산번호로 두어 읽기 · 찾기가 흔들리지 않게)
        title={a.assetNo}
        // 아래 줄 — "이름 · 모델" + 상태(시안). 사용자는 그 아래 머리 줄로 옮겼다 — 관리 책임자와 한 줄(03-decisions 13-98 · 리뷰 R-53)
        desc={
          <>
            {[a.name, a.model].filter(Boolean).join(' · ')}
            <span className={`chip chip--${a.opStatus.toLowerCase()}`}>{ko.opStatus[a.opStatus]}</span>
            {a.incidentStatus !== 'NONE' && (
              <span className={`chip chip--${a.incidentStatus.toLowerCase()}`}>
                {ko.incidentStatus[a.incidentStatus]}
              </span>
            )}
            {a.auditUnchecked && <span className="tag">{ko.auditTag}</span>}
            {/* 시안의 "번호 수정" — 제목은 자산번호 글자 그대로 두고(읽기 · 찾기) 아래 줄 끝에 둔다 */}
            {canWrite && <Link className="btn btn--sm asset-page__head-link" href={`${editHref}#assetNo`}>{ko.editAssetNo}</Link>}
          </>
        }
        primary={canWrite ? <Link className="btn btn--primary" href={assetEditHref(locale, a.id)}>{ko.edit}</Link> : undefined}
        // 위 층 모듈의 동작(분실 신고 등)은 더 보기에 — 주 버튼은 수정 하나다(03-decisions S-2)
        more={extra.map((x) => ({ label: x.label, href: `/${locale}${x.href}` }))}
      >
        {/*
          머리 줄 "사용자 {이름} · 관리 책임자 {이름} ({조직}) · 변경"(03-decisions 13-98 · 리뷰 R-53, 03-flows 21). 사용자 이름이 공개 범위로
          숨김이면 "사용자" 부분째 없다(07-permissions) — 없는 것(없음)과 숨긴 것(칸 없음)을 가른다
        */}
        <ManagerHead
          base={managerApi} view={a} candidates={candidates} locale={locale}
          lead={'holderName' in a ? (
            <span className="mgr-head__holder">
              <span className="mgr-head__label">{ko.colHolder}</span>{' '}
              {a.holderId && a.holderName ? <Link href={personHref(locale, a.holderId)}><b>{a.holderName}</b></Link> : <b>{a.holderName ?? managerText.none}</b>}
              {/* 같은 이름일 때만 "조직 · 직책"(리뷰 R-57) — 서버가 판정해 실었다. 가린 이름에는 오지 않는다 */}
              {a.holderSub && <PersonSub {...a.holderSub} locale={locale} />}
            </span>
          ) : undefined}
        />
      </PageHead>

      <ManagerTransferBox base={managerApi} view={a} body={ko.assetTransferBody} />

      {canWrite && allowed.length > 0 && (
        <AssetActions
          assetId={a.id}
          assetNo={a.assetNo}
          serial={'serial' in a ? a.serial ?? null : null}
          allowed={allowed}
          people={people.map((p) => ({ id: p.id, name: p.name, orgName: p.orgName, title: p.title }))}
          hasHolder={Boolean(a.holderId)}
        />
      )}

      {/*
        2단 — 왼쪽 정보 상자 하나, 오른쪽 이력(시안 v1.6 AssetDetail, step-U U-12j). 좁은 화면에서는 한 단.
        기본 정보 · 상세 정보 · 구매 정보 조각 · 첨부는 한 상자의 구획이다(13-63 원칙 ④, 리뷰 R-47 — 예전 카드 넷)
      */}
      <div className="asset-page__layout">
        <section className="asset-page__main card info-box" aria-label={ko.detailInfoLabel}>
          <div className="card">
            <h2>{ko.detailBasic}</h2>
            <dl>
              <dt>{ko.fieldClass}</dt>
              <dd>
                {a.classId && a.classPath ? <Link href={classHref(locale, a.classId)}>{a.classPath}</Link> : (a.classPath || '—')}
                {canWrite && <Link className="asset-page__inline-link" href={`${editHref}#class`}>{ko.changeClass}</Link>}
              </dd>
              <dt>{ko.fieldModel}</dt><dd>{a.model ?? '—'}</dd>
              {/* 숨긴 정보는 칸이 오지 않는다 — 줄째 그리지 않는다. "—" 는 값이 없다는 뜻이라 섞지 않는다(07-permissions) */}
              {'serial' in a && <><dt>{ko.fieldSerial}</dt><dd className="mono">{a.serial ?? '—'}</dd></>}
              {/* 사용자 이름 → 임직원 상세. id 는 이름과 같은 판정(`holderOf`)으로 온다 */}
              {'holderName' in a && (
                <>
                  <dt>{ko.colHolder}</dt>
                  <dd>
                    {a.holderId && a.holderName ? <Link href={personHref(locale, a.holderId)}>{a.holderName}</Link> : (a.holderName ?? '—')}
                    {a.holderSub && <PersonSub {...a.holderSub} locale={locale} />}
                  </dd>
                </>
              )}
              {/* 자산 상세는 등급만 보인다 — 점수는 직무 수정 칸에서만(screens.md "직무 및 보안 등급"). 출처는 등급 옆 한 줄 */}
              <dt>{ko.detailCia}</dt>
              <dd>
                <GradeTag grade={securityGrade(a.cia.c, a.cia.i, a.cia.a)} />
                <span className="asset-page__ciaSrc">{ciaSourceText(a)}</span>
              </dd>
              <dt>{ko.fieldOsProduct}</dt>
              <dd>{[a.osProduct, a.osRelease, a.osEdition].filter(Boolean).join(' ') || '—'}</dd>
            </dl>
          </div>

          {/*
            끝나는 날(screens.md "끝나는 날", 03-decisions 13-97 · 리뷰 R-52) — 무엇이 끝나는지 이름에 붙인 세 날짜를 한 묶음으로.
            줄마다 `div` 로 묶는다 — 가운데 보안 지원 종료 줄은 eol(층 2)의 조각이고, 조각 상자(`div`)가 곧 그 줄의 묶음이다.
            `dl` 의 자식이 `div` 와 `dt`/`dd` 로 섞이지 않게 lifecycle 의 두 줄도 `div` 로 묶는다
          */}
          <div className="card">
            <h2>{ko.endDatesTitle}</h2>
            <dl className="end-dates">
              <div>
                <EndDateRow id="end-warranty" label={ko.fieldWarranty} help={ko.endWarrantyHelp}>
                  <EndDay day={a.warrantyUntil} longPast={ko.warrantyEnded} />
                </EndDateRow>
              </div>
              <Panels ctx={ctx} place="asset.endDates" locale={locale} subjectId={a.id} />
              <div>
                <EndDateRow id="end-eol" label={ko.fieldEol} help={ko.endEolHelp}>
                  <EndDay day={a.eolUntil} longPast={ko.eolEnded} />
                </EndDateRow>
              </div>
            </dl>
            <NoReplaceCheck assetId={a.id} version={a.version} checked={a.noReplace} canEdit={canWrite && a.opStatus !== 'DISPOSED'} />
          </div>

          {a.attrs && a.attrDefs.length > 0 && (
            <div className="card">
              <div className="asset-page__card-head">
                <h2>{ko.detailAttrsTitle}</h2>
                <span className="asset-page__card-help">{ko.attrsHelp}</span>
                <Link className="asset-page__card-link" href={`/${locale}/settings/attributes`}>{ko.attrsManage}</Link>
              </div>
              <dl>
                {a.attrDefs.map((d) => (
                  // dt·dd 두 칸을 묶으므로 Fragment 에 key 를 준다. <> 에는 key 를 줄 수 없다.
                  <Fragment key={d.key}>
                    <dt>{d.label}</dt>
                    <dd>
                      {formatAttr(a.attrs?.[d.key])}
                      {d.inherited && <span className="tag">상위</span>}
                    </dd>
                  </Fragment>
                ))}
              </dl>
            </div>
          )}

          {/* 위 층 모듈의 칸(예: 구매 정보)은 조각으로 받는다(04-architecture) */}
          <Panels ctx={ctx} place="asset.detail" locale={locale} subjectId={a.id} />

          <AttachmentPanel target={{ assetId: a.id }} canWriteAsset={canWrite} />
        </section>

        {/* 오른쪽 — 이 자산의 이력, 최근 순. 처음 5건, 더 있으면 "전체 보기"(`?history=all`, 03-decisions 13-37) */}
        <aside className="card asset-page__history" aria-labelledby="asset-history-title">
          <div className="asset-page__card-head">
            <h2 id="asset-history-title">{ko.detailEvents}</h2>
            <span className="asset-page__card-help">{ko.historyRecent}</span>
            {/* 주소를 바꾸는 링크라 자바스크립트 없이 펼치고 접는다. 다른 칸은 주소에 없으므로 그대로다 */}
            {moreHistory && (
              <Link className="btn btn--sm asset-page__card-btn" href={allHistory ? base : `${base}?history=all`} scroll={false}>
                {allHistory ? ko.historyFold : ko.historyAll}
              </Link>
            )}
          </div>
          {events.length === 0 ? <p className="empty">{ko.historyEmpty}</p> : (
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
                      {assetEventWork(e.type).detail && <strong>{assetEventWork(e.type).detail}</strong>}
                    </span>
                    <span className="num asset-history__at">{showDate(e.at)}</span>
                  </p>
                  <p className="asset-history__actor">
                    {/* 수행자 이름 → 임직원 상세(이어진 사람이 있을 때, 03-decisions 13-51) */}
                    {e.actorPersonId ? <Link href={personHref(locale, e.actorPersonId)}>{e.actor}</Link> : e.actor}
                    {/* 같은 이름일 때만 "조직 · 직책"(리뷰 R-57) — 이어진 임직원이 있는 수행자만 */}
                    {e.actorSub && <PersonSub {...e.actorSub} locale={locale} />}
                    {e.byManager && <span className="tag tag--quiet">{managerText.byManagerTag}</span>}
                  </p>
                  <p className="asset-history__source">
                    {/* 출처 코드(ui · csv …)는 화면의 말로(06-glossary "문자열 칸의 값", 리뷰 R-44) */}
                    {Object.hasOwn(ko.eventSource, e.source) ? ko.eventSource[e.source] : e.source}
                    {e.path && <small className="changes__path">{e.path}</small>}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </aside>
      </div>
    </section>
  )
}

/** 만료일 한 칸. 날짜 아래에 남은 날("만료 31일 전", 13-104)을 작게 붙인다. */
function formatAttr(v: unknown): string {
  if (v === undefined || v === null || v === '') return '—'
  if (typeof v === 'boolean') return v ? '예' : '아니오'
  return String(v)
}
