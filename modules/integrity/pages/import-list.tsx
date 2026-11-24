import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { orNotFound } from '@/core/http/page-guard'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { listImports } from '../service'
import { ko } from '../locales/ko'
import { RevertDialog, UploadForm } from './import-actions'

/** CSV 가져오기 — 올리기와 이력(03-flows 14). 되돌리기는 이력에서 들어간다(screens "되돌리기"). */
export default async function ImportListPage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const batches = await orNotFound(listImports(ctx))

  return (
    <section className="import">
      <Tabs items={tabsOf(ctx, '/import')} current="/import" locale={locale} />
      <header className="import__head">
        <h1>{ko.importTitle}</h1>
        <p>{ko.importHelp}</p>
      </header>
      <div className="card import__upload">
        <p className="form-help">{ko.importRule}</p>
        <p className="form-help">{ko.importFormat}</p>
        <p className="form-help mono">{ko.importColumns}</p>
        <UploadForm locale={locale} />
      </div>

      <h2 className="import__sub">{ko.importHistory}</h2>
      {batches.length === 0 ? <p className="empty">{ko.importHistoryEmpty}</p> : (
        <div className="table-scroll">
          <table className="import__table">
            <thead><tr><th>{ko.importColFile}</th><th>{ko.importColWhen}</th><th>{ko.colStatus}</th><th>{ko.importColResult}</th><th>{ko.actions}</th></tr></thead>
            <tbody>
              {batches.map((b) => (
                <tr key={b.id}>
                  <td><Link href={`/${locale}/import/${b.id}`}>{b.filename}</Link></td>
                  <td className="num">{b.uploadedAt}</td>
                  <td><span className="tag">{ko.importStatus[b.status]}</span></td>
                  <td className="form-help">
                    {b.created === null ? `${b.rowCount}행` : ko.importCounts({
                      created: b.created ?? 0, updated: b.updated ?? 0, unchanged: b.unchanged ?? 0, conflict: b.conflict ?? 0, error: b.error ?? 0,
                    })}
                  </td>
                  <td>{b.revertable && <RevertDialog batchId={b.id} version={b.version} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
