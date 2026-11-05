import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { canWriteAsset } from '@/core/domain/auth/policy'
import { listLeafClasses } from '@/modules/classification/reads'
import { listAssets } from '../service'
import type { IncidentStatus, OpStatus } from '../dto'
import { isDateUrgent } from '../rules'
import { ko } from '../locales/ko'

const OPS: OpStatus[] = ['IN_USE', 'WIPE_PENDING', 'IN_STOCK', 'REPAIR', 'DISPOSED']
const INCIDENTS: IncidentStatus[] = ['SUSPECT_LOST', 'INVESTIGATING', 'LOST']

export default async function AssetListPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ classId?: string; opStatus?: string; incidentStatus?: string; q?: string }>
}) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const q = await props.searchParams

  const [rows, classes] = await Promise.all([
    listAssets(ctx, {
      classId: q.classId || undefined,
      opStatus: OPS.includes(q.opStatus as OpStatus) ? (q.opStatus as OpStatus) : undefined,
      incidentStatus: INCIDENTS.includes(q.incidentStatus as IncidentStatus)
        ? (q.incidentStatus as IncidentStatus)
        : undefined,
      q: q.q || undefined,
    }),
    listLeafClasses(ctx),
  ])

  return (
    <section className="assets">
      <header className="assets__head">
        <h1>{ko.listTitle}</h1>
        <p>{ko.listHelp}</p>
      </header>

      <form className="assets__filter" method="get">
        <div>
          <label htmlFor="classId">{ko.colClass}</label>
          <select id="classId" name="classId" defaultValue={q.classId ?? ''}>
            <option value="">{ko.filterAll}</option>
            {classes.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.code})</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="opStatus">{ko.colStatus}</label>
          <select id="opStatus" name="opStatus" defaultValue={q.opStatus ?? ''}>
            <option value="">{ko.filterAll}</option>
            {OPS.map((s) => <option key={s} value={s}>{ko.opStatus[s]}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="incidentStatus">사고 상태</label>
          <select id="incidentStatus" name="incidentStatus" defaultValue={q.incidentStatus ?? ''}>
            <option value="">{ko.filterAll}</option>
            {INCIDENTS.map((s) => <option key={s} value={s}>{ko.incidentStatus[s]}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="q">{ko.search}</label>
          <input id="q" name="q" defaultValue={q.q ?? ''} />
        </div>
        <button type="submit" className="btn">{ko.find}</button>
        {canWriteAsset(ctx) && (
          <Link className="btn btn--primary" href={`/${locale}/assets/new`}>{ko.add}</Link>
        )}
      </form>

      {rows.length === 0 ? (
        <p className="assets__empty">{ko.listEmpty}</p>
      ) : (
        <div className="assets__scroll">
          <table className="assets__table">
            <thead>
              <tr>
                <th>{ko.colNo}</th><th>{ko.colName}</th><th>{ko.colClass}</th>
                <th>{ko.colHolder}</th><th>{ko.colStatus}</th><th>{ko.colTags}</th>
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
                  <td>{r.holderName ?? ''}</td>
                  <td>
                    <span className={`chip chip--${r.opStatus.toLowerCase()}`}>
                      {ko.opStatus[r.opStatus]}
                    </span>
                  </td>
                  <td>
                    {r.incidentStatus !== 'NONE' && (
                      <span className="chip chip--incident">{ko.incidentStatus[r.incidentStatus]}</span>
                    )}
                    {r.auditFlag && <span className="tag">{ko.auditTag}</span>}
                  </td>
                  <td className="assets__num">
                    {r.warrantyUntil ? (
                      <span className={isDateUrgent(r.warrantyDays) ? 'is-urgent' : undefined}>
                        {r.warrantyUntil}
                        {r.warrantyDays !== null && r.warrantyDays < 0 && ` (${ko.expired})`}
                      </span>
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
