import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { canDisposeAsset, canWriteAsset } from '@/core/domain/auth/policy'
import { listAssignablePeople } from '@/modules/directory/reads'
import { getAsset } from '../service'
import { ko } from '../locales/ko'
import { AssetActions } from './asset-actions'

export default async function AssetDetailPage(props: {
  params: Promise<{ locale: string; id: string }>
}) {
  const ctx = await requireCtx()
  const { locale, id } = await props.params
  const a = await getAsset(ctx, id)
  const canWrite = canWriteAsset(ctx)
  const people = canWrite ? await listAssignablePeople(ctx) : []

  // 폐기는 최고관리자만 — 권한이 없으면 버튼 자체를 주지 않는다.
  const allowed = a.allowed.filter((x) => x !== 'DISPOSE' || canDisposeAsset(ctx))

  return (
    <section className="asset-page">
      <header className="asset-page__head">
        <h1>{a.assetNo}</h1>
        <p>
          {a.name}
          <span className={`chip chip--${a.opStatus.toLowerCase()}`}>{ko.opStatus[a.opStatus]}</span>
          {a.incidentStatus !== 'NONE' && (
            <span className="chip chip--incident">{ko.incidentStatus[a.incidentStatus]}</span>
          )}
          {a.auditFlag && <span className="tag">{ko.auditTag}</span>}
        </p>
        <nav className="asset-page__nav">
          <Link className="btn" href={`/${locale}/assets`}>{ko.back}</Link>
          {canWrite && (
            <Link className="btn" href={`/${locale}/assets/${a.id}/edit`}>{ko.edit}</Link>
          )}
        </nav>
      </header>

      {canWrite && allowed.length > 0 && (
        <AssetActions
          assetId={a.id}
          allowed={allowed}
          people={people.map((p) => ({ id: p.id, name: p.name, orgName: p.orgName }))}
        />
      )}

      <div className="asset-page__cards">
        <div className="card">
          <h2>{ko.detailBasic}</h2>
          <dl>
            <dt>{ko.fieldClass}</dt><dd>{a.classPath || '—'}</dd>
            <dt>{ko.colHolder}</dt><dd>{a.holderName ?? '—'}</dd>
            <dt>{ko.fieldSerial}</dt><dd className="mono">{a.serial ?? '—'}</dd>
            <dt>{ko.fieldModel}</dt><dd>{a.model ?? '—'}</dd>
            <dt>{ko.fieldOsProduct}</dt>
            <dd>{[a.osProduct, a.osRelease, a.osEdition].filter(Boolean).join(' ') || '—'}</dd>
            <dt>{ko.fieldWarranty}</dt><dd className="mono">{a.warrantyUntil ?? '—'}</dd>
            <dt>{ko.fieldEol}</dt><dd className="mono">{a.eolUntil ?? '—'}</dd>
          </dl>
        </div>

        <div className="card">
          <h2>{ko.detailCia}</h2>
          <p className="asset-page__cia">{a.cia.c} / {a.cia.i} / {a.cia.a}</p>
          <p className="asset-page__ciaSrc">{ko.ciaSource[a.ciaSource]}</p>
        </div>

        {a.attrDefs.length > 0 && (
          <div className="card">
            <h2>{ko.attrsTitle}</h2>
            <dl>
              {a.attrDefs.map((d) => (
                <>
                  <dt key={`${d.key}-t`}>{d.label}</dt>
                  <dd key={`${d.key}-d`}>
                    {formatAttr(a.attrs[d.key])}
                    {d.inherited && <span className="tag">상위</span>}
                  </dd>
                </>
              ))}
            </dl>
          </div>
        )}
      </div>

      <h2 className="asset-page__sub">{ko.detailEvents}</h2>
      <div className="asset-page__scroll">
        <table className="events__table">
          <thead>
            <tr><th>일자</th><th>이벤트</th><th>수행자</th><th>경로</th></tr>
          </thead>
          <tbody>
            {a.events.map((e) => (
              <tr key={e.id}>
                <td className="mono">{e.at.replace('T', ' ').slice(0, 16)}</td>
                <td>{ko.eventType[e.type] ?? e.type}</td>
                <td className="mono">{e.actorId ?? ''}</td>
                <td>{e.source}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function formatAttr(v: unknown): string {
  if (v === undefined || v === null || v === '') return '—'
  if (typeof v === 'boolean') return v ? '예' : '아니오'
  return String(v)
}
