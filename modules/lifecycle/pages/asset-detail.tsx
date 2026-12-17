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
import { DaysLeftBare } from '@/core/ui/days-left'
import { common } from '@/core/locales/ko'
import { listAssignablePeople } from '@/modules/directory/reads'
import { getAsset, listAssetManagerCandidates } from '../service'
import { ciaSourceText, dayClass, daysUntil, endTimeline, type EndTimeline } from '../rules'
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
  const grade = securityGrade(a.cia.c, a.cia.i, a.cia.a)
  const warrantyDays = daysUntil(a.warrantyUntil)
  // 끝나는 날 타임라인 — 날짜가 하나도 없으면 null(타임라인을 빼고 세 칸만, 시안 README "자산 상세")
  const ends = endTimeline([{ key: 'warranty', day: a.warrantyUntil }, { key: 'eol', day: a.eolUntil }])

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
        // 아래 줄 — "이름 · 모델" + 상태(시안). 사용자 · 관리 책임자는 아래 요약 카드로 옮겼다(인포그래픽형, 리뷰 R-153)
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
      />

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
        요약 카드 줄(시안 AssetDetailInfo, 리뷰 R-153) — 사용자 · 관리 책임자 · 보안 등급 · 무상 수리 만료. 사용자 이름이 공개 범위로 숨김이면
        카드째 없다(07-permissions — 없는 것 "—" 과 숨긴 것을 가른다). 빠진 카드의 자리는 남은 카드가 나눈다(README 공통 판단 3과 같은 원칙)
      */}
      <section className="asset-kpis" aria-label={ko.kpiLabel}>
        {'holderName' in a && (
          <section className="asset-kpi" aria-labelledby="kpi-holder">
            <h2 className="asset-kpi__title" id="kpi-holder">{ko.colHolder}</h2>
            <p className="asset-kpi__big">
              {a.holderId && a.holderName ? <Link href={personHref(locale, a.holderId)}>{a.holderName}</Link>
                : a.holderName ?? <span className="asset-kpi__none">—</span>}
            </p>
            {/* 같은 이름일 때만 "조직 · 직책"(리뷰 R-57) — 서버가 판정해 실었다 */}
            {a.holderSub && <p className="asset-kpi__sub"><PersonSub {...a.holderSub} locale={locale} /></p>}
          </section>
        )}
        {(a.manager !== undefined || a.can.assignManager) && (
          <section className="asset-kpi" aria-labelledby="kpi-manager">
            <h2 className="asset-kpi__title" id="kpi-manager">{managerText.label}</h2>
            {/* 03-flows 21 — 변경은 최고 관리자에게만. 없으면 "없음"(주황) + "관리 책임자 지정"(지정 권한이 있을 때만, README "자산 상세") */}
            <ManagerHead base={managerApi} view={a} candidates={candidates} locale={locale} card />
          </section>
        )}
        <section className="asset-kpi" aria-labelledby="kpi-grade">
          <h2 className="asset-kpi__title" id="kpi-grade">{ko.detailCia}</h2>
          <p className="asset-kpi__big">{common.securityGrade(grade)}</p>
          {/* 게이지 8px(03-decisions 13-251 보충 — 칸을 없앰). 1등급(가장 높음)이 가득, 채움 = (4 − 등급) ÷ 3. 같은 값을 글자로도 준다 */}
          <div className="asset-kpi__grade" role="img" aria-label={ko.gradeBar(grade)}>
            <span style={{ width: `${((4 - grade) / 3) * 100}%` }} />
          </div>
          <p className="asset-kpi__sub">{ciaSourceText(a)}</p>
        </section>
        <section className="asset-kpi" aria-labelledby="kpi-warranty">
          <h2 className="asset-kpi__title" id="kpi-warranty">{ko.fieldWarranty}</h2>
          <p className="asset-kpi__big tnum">{a.warrantyUntil ? showDate(a.warrantyUntil) : <span className="asset-kpi__none">—</span>}</p>
          {warrantyDays !== null && (
            <p className={`asset-kpi__sub dday ${dayClass(warrantyDays)}`}>
              <DaysLeftBare event={common.dayEvent.expire} days={warrantyDays} longPast={ko.warrantyEnded} />
            </p>
          )}
        </section>
      </section>

      <div className="asset-page__layout">
        {/*
          끝나는 날(screens.md "끝나는 날", 03-decisions 13-97 · 리뷰 R-52) — 위에 오늘부터의 타임라인(lifecycle 이 가진 두 날짜), 아래 세 칸.
          가운데 보안 지원 종료 칸은 eol(층 2)의 조각이라 이 화면이 날짜를 모른다 — 타임라인에는 그리지 않고 칸에만 둔다
        */}
        <section className="info-card asset-ends" aria-labelledby="asset-ends-title">
          <div className="info-card__head">
            <h2 className="info-card__title" id="asset-ends-title">{ko.endDatesTitle}</h2>
            {ends && <p className="info-card__note">{ko.endsRange(ends.fromYear, ends.toYear)}</p>}
          </div>
          {ends && <EndsTimeline t={ends} labels={{ warranty: ko.fieldWarranty, eol: ko.fieldEol }} />}
          <dl className="end-dates asset-ends__boxes">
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
        </section>

        <section className="info-card asset-basic" aria-labelledby="asset-basic-title">
          <h2 className="info-card__title" id="asset-basic-title">{ko.detailBasic}</h2>
          <dl className="asset-basic__dl">
            <dt>{ko.fieldClass}</dt>
            <dd>
              {a.classId && a.classPath ? <Link href={classHref(locale, a.classId)}>{a.classPath}</Link> : (a.classPath || '—')}
              {canWrite && <Link className="asset-page__inline-link" href={`${editHref}#class`}>{ko.changeClass}</Link>}
            </dd>
            <dt>{ko.fieldModel}</dt><dd>{a.model ?? '—'}</dd>
            {/* 숨긴 정보는 칸이 오지 않는다 — 줄째 그리지 않는다. "—" 는 값이 없다는 뜻이라 섞지 않는다(07-permissions) */}
            {'serial' in a && <><dt>{ko.fieldSerial}</dt><dd className="mono">{a.serial ?? '—'}</dd></>}
            <dt>{ko.fieldOsProduct}</dt>
            <dd>{[a.osProduct, a.osRelease, a.osEdition].filter(Boolean).join(' ') || '—'}</dd>
          </dl>
        </section>
      </div>

      {/*
        상세 정보 · 구매 정보(cost 조각) · 첨부 — 한 상자의 구획(13-63 원칙 ④, 리뷰 R-47). 구매가 · 취득일은 cost(층 2)가 그리는 조각이라
        기본 정보 카드로 옮기지 않는다(04-architecture)
      */}
      <section className="info-card info-box asset-page__more" aria-label={ko.detailInfoLabel}>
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
                    {assetEventWork(e.type).detail && <strong>{assetEventWork(e.type).detail}</strong>}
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
  if (typeof v === 'boolean') return v ? '예' : '아니오'
  return String(v)
}

/**
 * 끝나는 날 타임라인(시안 `AssetDetailInfo`) — 오늘(검은 점)과 끝나는 날(강조색 점)을 한 줄에. 같은 날짜 · 남은 날은 아래 세 칸이 글자로
 * 주므로 이 그림은 화면 읽기 프로그램에 숨긴다(R-153 완료 조건 "같은 값을 글자로도"). 점 글자는 번갈아 아래 · 위(오늘 글자가 위), 오른쪽 끝 가까이는 오른쪽 맞춤
 */
function EndsTimeline({ t, labels }: { t: EndTimeline; labels: Record<string, string> }) {
  return (
    <div className="ends-tl" aria-hidden="true">
      <div className="ends-tl__line" />
      {t.ticks.map((k) => (
        <span key={k.year} className="ends-tl__tick" style={{ left: `${k.pos}%` }}><span>{k.year}</span></span>
      ))}
      <span className="ends-tl__dot ends-tl__dot--today" style={{ left: `${t.todayPos}%` }} />
      <span className={`ends-tl__label ends-tl__label--today${t.todayPos > 72 ? ' is-end' : ''}`} style={{ left: `${t.todayPos}%` }}>
        {ko.endsToday(showDate(t.today))}
      </span>
      {t.points.map((p, i) => {
        const down = i % 2 === 0
        return (
          <Fragment key={p.key}>
            <span className="ends-tl__dot" style={{ left: `${p.pos}%` }} />
            <span
              className={`ends-tl__label${down ? ' is-down' : ' is-up'}${p.pos > 72 ? ' is-end' : ''}`}
              style={{ left: `${p.pos}%` }}
            >
              <b>{labels[p.key]} {showDate(p.day)}</b>
              <small className={`dday ${dayClass(p.days)}`}><DaysLeftBare event={common.dayEvent.expire} days={p.days} longPast="" /></small>
            </span>
          </Fragment>
        )
      })}
    </div>
  )
}
