import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { AutoFilter } from '@/core/ui/auto-filter'
import { showDate } from '@/core/ui/date'
import { canRegisterAsset, canSeeField } from '@/core/domain/auth/policy'
import { listLeafClasses } from '@/modules/classification/reads'
import { listAssignablePeople, listOrgOptions } from '@/modules/directory/reads'
import { listAssets, type DateWindow } from '../service'
import type { IncidentStatus, OpStatus } from '../dto'
import { dayClass, dayText } from '../rules'
import { managerText } from '@/core/locales/ko'
import { ko } from '../locales/ko'
import { fields } from '../visibility'

const OPS: OpStatus[] = ['IN_USE', 'WIPE_REQUIRED', 'IN_STOCK', 'REPAIR', 'DISPOSED']
const INCIDENTS: IncidentStatus[] = ['SUSPECT_LOST', 'INVESTIGATING', 'LOST']
const WINDOWS: DateWindow[] = ['month', 'past']

type Query = {
  classId?: string
  opStatus?: string
  incidentStatus?: string
  holderId?: string
  orgId?: string
  warranty?: string
  eol?: string
  auditUnchecked?: string
  managerLeft?: string
  q?: string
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

  const rows = await listAssets(ctx, {
    classId: pick(q.classId, classes.map((c) => c.id)),
    opStatus: pick(q.opStatus, OPS),
    incidentStatus: pick(q.incidentStatus, INCIDENTS),
    holderId: pick(q.holderId, people.map((p) => p.id)),
    orgId: pick(q.orgId, orgs.map((o) => o.id)),
    warranty: pick(q.warranty, WINDOWS),
    eol: pick(q.eol, WINDOWS),
    auditUnchecked: q.auditUnchecked === '1' || undefined,
    // 관리 책임자 재지정 필요 — 맡은 사람이 퇴사한 자산만(02-data-model `asset.managerId`). 고칠 수 있는 사람에게만 보인다
    managerLeft: canRegister && q.managerLeft === '1' ? true : undefined,
    q: q.q?.trim() || undefined,
  })

  return (
    <section className="assets">
      <Tabs items={tabs} current="/assets" locale={locale} />
      <PageHead
        title={ko.listTitle}
        desc={ko.listHelp}
        primary={canRegister ? <Link className="btn btn--primary" href={`/${locale}/assets/new`}>{ko.addAsset}</Link> : undefined}
      />

      {/* 고르면 곧바로 거른다 — "조회" 버튼 없음(03-decisions S-1). 상태 버튼은 05-questions U12-1 의 답을 받은 뒤 */}
      <AutoFilter className="assets__filter" label={ko.listTitle}>
        <div>
          <label htmlFor="classId">{ko.colClass}</label>
          <select id="classId" name="classId" defaultValue={q.classId ?? ''}>
            <option value="">{ko.filterAll}</option>
            {classes.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.code})</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="opStatus">{ko.colOpStatus}</label>
          <select id="opStatus" name="opStatus" defaultValue={q.opStatus ?? ''}>
            <option value="">{ko.filterAll}</option>
            {OPS.map((s) => <option key={s} value={s}>{ko.opStatus[s]}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="incidentStatus">{ko.colIncident}</label>
          <select id="incidentStatus" name="incidentStatus" defaultValue={q.incidentStatus ?? ''}>
            <option value="">{ko.filterAll}</option>
            {INCIDENTS.map((s) => <option key={s} value={s}>{ko.incidentStatus[s]}</option>)}
          </select>
        </div>
        {seeHolder && (
          <>
            <div>
              <label htmlFor="holderId">{ko.filterHolder}</label>
              <select id="holderId" name="holderId" defaultValue={q.holderId ?? ''}>
                <option value="">{ko.filterAll}</option>
                {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="orgId">{ko.filterOrg}</label>
              <select id="orgId" name="orgId" defaultValue={q.orgId ?? ''}>
                <option value="">{ko.filterAll}</option>
                {orgs.map((o) => <option key={o.id} value={o.id}>{o.path}</option>)}
              </select>
            </div>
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
        <div>
          <label htmlFor="q">{ko.searchAsset}</label>
          <input id="q" name="q" type="search" defaultValue={q.q ?? ''} />
        </div>
      </AutoFilter>

      {rows.length === 0 ? (
        <p className="assets__empty">{ko.listEmpty}</p>
      ) : (
        <div className="assets__scroll">
          <table className="assets__table">
            <thead>
              <tr>
                <th>{ko.colNo}</th><th>{ko.colName}</th><th>{ko.colClass}</th>
                <th>{ko.colHolder}</th><th>{ko.colOpStatus}</th><th>{ko.colTags}</th>
                <th>{ko.colWarranty}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="assets__no">
                    <Link href={`/${locale}/assets/${r.id}`}>{r.assetNo}</Link>
                  </td>
                  <td>{r.name}</td>
                  <td>{r.classPath}</td>
                  {/* 숨김이면 칸이 오지 않는다 — 본인 자산만 이름이 있다 */}
                  <td>{r.holderName ?? ''}</td>
                  <td>
                    <span className={`chip chip--${r.opStatus.toLowerCase()}`}>
                      {ko.opStatus[r.opStatus]}
                    </span>
                  </td>
                  <td>
                    {r.incidentStatus !== 'NONE' && (
                      <span className={`chip chip--${r.incidentStatus.toLowerCase()}`}>
                        {ko.incidentStatus[r.incidentStatus]}
                      </span>
                    )}
                    {r.auditUnchecked && <span className="tag">{ko.auditTag}</span>}
                  </td>
                  <td className="assets__num">
                    {r.warrantyUntil ? (
                      <>
                        {showDate(r.warrantyUntil)}
                        <small className={`dday ${dayClass(r.warrantyDays)}`}>
                          {dayText(r.warrantyDays, ko.warrantyEnded)}
                        </small>
                      </>
                    ) : ''}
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
