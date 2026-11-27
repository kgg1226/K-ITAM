import { Fragment } from 'react'
import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { assetActionsOf } from '@/core/slots'
import { Panels } from '@/core/ui/panels'
import { PageHead } from '@/core/ui/page-head'
import { showDate } from '@/core/ui/date'
import { uuidOr404 } from '@/core/http/page-guard'
import { canDisposeAsset } from '@/core/domain/auth/policy'
import { ManagerHead, ManagerTransferBox } from '@/core/ui/manager'
import { managerText } from '@/core/locales/ko'
import { securityGrade } from '@/core/domain/security-grade'
import { GradeTag } from '@/core/ui/grade-tag'
import { listAssignablePeople } from '@/modules/directory/reads'
import { getAsset, listAssetManagerCandidates } from '../service'
import { ciaSourceText, dayClass, dayText, daysUntil } from '../rules'
import { ko } from '../locales/ko'
import { AssetActions } from './asset-actions'
import { AttachmentPanel } from './attachment-panel'

export default async function AssetDetailPage(props: {
  params: Promise<{ locale: string; id: string }>
}) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const id = uuidOr404((await props.params).id)
  const a = await getAsset(ctx, id)
  // `asset` 수정 또는 그 자산의 관리 책임자 — 서버가 그 자산으로 판정했다(07-permissions, 단계 U-5b)
  const canWrite = a.can.write
  const [people, candidates] = await Promise.all([
    canWrite ? listAssignablePeople(ctx) : Promise.resolve([]),
    a.can.assignManager ? listAssetManagerCandidates(ctx) : Promise.resolve(null),
  ])
  const managerApi = `/api/lifecycle/assets/${a.id}/manager`

  // 폐기는 시스템 운영자만 — 권한이 없으면 버튼 자체를 주지 않는다.
  const allowed = a.allowed.filter((x) => x !== 'DISPOSE' || canDisposeAsset(ctx))
  // 위 층 모듈의 동작(분실 신고 등). core 가 모아 준다 — 이 화면은 그 모듈을 모른다(rulebook 04-ui).
  // 사용자가 이 사람에게 숨김이면 id 도 오지 않는다(05-questions U4-3) — 그때는 남의 자산이므로 비어 있는 것으로 넘긴다.
  const extra = assetActionsOf(ctx, { id: a.id, holderId: a.holderId ?? null, opStatus: a.opStatus, incidentStatus: a.incidentStatus })

  return (
    <section className="asset-page">
      <nav className="asset-page__crumb" aria-label={ko.back}>
        <Link href={`/${locale}/assets`}>{ko.back}</Link>
      </nav>
      <PageHead
        title={a.assetNo}
        desc={
          <>
            {a.name}
            <span className={`chip chip--${a.opStatus.toLowerCase()}`}>{ko.opStatus[a.opStatus]}</span>
            {a.incidentStatus !== 'NONE' && (
              <span className={`chip chip--${a.incidentStatus.toLowerCase()}`}>
                {ko.incidentStatus[a.incidentStatus]}
              </span>
            )}
            {a.auditUnchecked && <span className="tag">{ko.auditTag}</span>}
          </>
        }
        primary={canWrite ? <Link className="btn btn--primary" href={`/${locale}/assets/${a.id}/edit`}>{ko.edit}</Link> : undefined}
        // 위 층 모듈의 동작(분실 신고 등)은 더 보기에 — 주 버튼은 수정 하나다(03-decisions S-2)
        more={extra.map((x) => ({ label: x.label, href: `/${locale}${x.href}` }))}
      >
        {/* 머리의 "관리 책임자 {이름} ({조직}) · 변경"(screens.md "소프트웨어 상세" — 자산 상세도 같다, 03-flows 21) */}
        <ManagerHead base={managerApi} view={a} candidates={candidates} />
      </PageHead>

      <ManagerTransferBox base={managerApi} view={a} body={ko.assetTransferBody} />

      {canWrite && allowed.length > 0 && (
        <AssetActions
          assetId={a.id}
          assetNo={a.assetNo}
          serial={'serial' in a ? a.serial ?? null : null}
          allowed={allowed}
          people={people.map((p) => ({ id: p.id, name: p.name, orgName: p.orgName }))}
          hasHolder={Boolean(a.holderId)}
        />
      )}

      <div className="asset-page__cards">
        <div className="card">
          <h2>{ko.detailBasic}</h2>
          <dl>
            <dt>{ko.fieldClass}</dt><dd>{a.classPath || '—'}</dd>
            {/* 숨긴 정보는 칸이 오지 않는다 — 줄째 그리지 않는다. "—" 는 값이 없다는 뜻이라 섞지 않는다(07-permissions) */}
            {'holderName' in a && <><dt>{ko.colHolder}</dt><dd>{a.holderName ?? '—'}</dd></>}
            {'serial' in a && <><dt>{ko.fieldSerial}</dt><dd className="mono">{a.serial ?? '—'}</dd></>}
            <dt>{ko.fieldModel}</dt><dd>{a.model ?? '—'}</dd>
            <dt>{ko.fieldOsProduct}</dt>
            <dd>{[a.osProduct, a.osRelease, a.osEdition].filter(Boolean).join(' ') || '—'}</dd>
            <dt>{ko.fieldWarranty}</dt>
            <dd className="mono"><DayCell day={a.warrantyUntil} past={ko.warrantyEnded} /></dd>
            <dt>{ko.fieldEol}</dt>
            <dd className="mono"><DayCell day={a.eolUntil} past={ko.eolEnded} /></dd>
          </dl>
        </div>

        <div className="card">
          <h2>{ko.detailCia}</h2>
          {/* 자산 상세는 등급만 보인다 — 점수는 직무 수정 칸에서만(screens.md "직무 및 보안 등급") */}
          <p className="asset-page__cia"><GradeTag grade={securityGrade(a.cia.c, a.cia.i, a.cia.a)} /></p>
          <p className="asset-page__ciaSrc">{ciaSourceText(a)}</p>
        </div>

        {a.attrs && a.attrDefs.length > 0 && (
          <div className="card">
            <h2>{ko.attrsTitle}</h2>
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
      </div>

      {/* 위 층 모듈의 칸(예: 구매 정보)은 조각으로 받는다(04-architecture) */}
      <Panels ctx={ctx} place="asset.detail" locale={locale} subjectId={a.id} />

      <AttachmentPanel target={{ assetId: a.id }} canWriteAsset={canWrite} />

      <h2 className="asset-page__sub">{ko.detailEvents}</h2>
      <div className="asset-page__scroll">
        <table className="events__table">
          <thead>
            <tr><th>일자</th><th>이벤트</th><th>수행자</th><th>경로</th></tr>
          </thead>
          <tbody>
            {a.events.map((e) => (
              <tr key={e.id}>
                <td className="mono">{showDate(e.at)}</td>
                <td>{ko.eventType[e.type] ?? e.type}</td>
                <td>
                  {e.actor}
                  {e.byManager && <span className="tag tag--quiet">{managerText.byManagerTag}</span>}
                </td>
                <td>
                  {e.source}
                  {e.path && <small className="changes__path">{e.path}</small>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

/** 만료일 한 칸. 날짜 아래에 D-day 를 작게 붙인다. */
function DayCell({ day, past }: { day: string | null; past: string }) {
  if (!day) return <>—</>
  const d = daysUntil(day)
  return (
    <>
      {showDate(day)}
      <small className={`dday ${dayClass(d)}`}>{dayText(d, past)}</small>
    </>
  )
}

function formatAttr(v: unknown): string {
  if (v === undefined || v === null || v === '') return '—'
  if (typeof v === 'boolean') return v ? '예' : '아니오'
  return String(v)
}
