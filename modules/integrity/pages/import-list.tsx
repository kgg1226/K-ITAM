import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { orNotFound } from '@/core/http/page-guard'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { showDate } from '@/core/ui/date'
import { PageHead } from '@/core/ui/page-head'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
import { getImportTemplatePlan, listImports } from '../service'
import { ko } from '../locales/ko'
import { RevertDialog, UploadForm } from './import-actions'
import { ImportSteps } from './import-steps'
import { ImportTemplate } from './import-template'

/**
 * CSV 가져오기 — 예시 파일 받기 · 올리기와 이력(03-flows 14, screens "CSV 가져오기"). 되돌리기는 이력에서 들어간다.
 * 고른 분류는 주소의 `?class=` 다(여럿, 고른 순서).
 */
export default async function ImportListPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const raw = (await props.searchParams).class
  const classIds = (Array.isArray(raw) ? raw : raw ? [raw] : []).filter((x) => UUID.test(x))
  const [batches, template] = await Promise.all([
    orNotFound(listImports(ctx)),
    orNotFound(getImportTemplatePlan(ctx, classIds)),
  ])

  return (
    <section className="import">
      <Tabs items={tabsOf(ctx, '/import')} current="/import" locale={locale} />
      <PageHead title={ko.importTitle} desc={ko.importHelp} />
      <ImportSteps current={1} />
      <ImportTemplate t={template} locale={locale} />
      <section className="card import__upload" aria-label={ko.uploadTitle}>
        <h2>{ko.uploadTitle}</h2>
        <UploadForm locale={locale} />
        <p className="form-help">{ko.uploadNote}</p>
        <p className="form-help">{ko.importRule}</p>
        <p className="form-help">{ko.importFormat}</p>
      </section>

      <h2 className="import__sub">{ko.importHistory}</h2>
      {batches.length === 0 ? <p className="empty">{ko.importHistoryEmpty}</p> : (
        <div className="table-scroll">
          <table className="import__table">
            <thead><tr><th>{ko.importColFile}</th><th>{ko.importColWhen}</th><th>{ko.colStatus}</th><th>{ko.importColResult}</th><th>{ko.actions}</th></tr></thead>
            <tbody>
              {batches.map((b) => (
                <tr key={b.id}>
                  <td><Link href={`/${locale}/import/${b.id}`}>{b.filename}</Link></td>
                  <td className="num">{showDate(b.uploadedAt)}</td>
                  <td><span className="tag">{ko.importStatus[b.status]}</span></td>
                  <td className="form-help">
                    {b.created === null ? ko.importRowCount(b.rowCount) : ko.importCounts({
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
