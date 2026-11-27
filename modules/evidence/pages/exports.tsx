import { requireCtx } from '@/core/auth/require-ctx'
import { canExport } from '@/core/domain/auth/policy'
import { fileSize } from '@/core/domain/file-size'
import { orNotFound } from '@/core/http/page-guard'
import { showDate } from '@/core/ui/date'
import { PageHead } from '@/core/ui/page-head'
import { listExports } from '../service'
import { ko } from '../locales/ko'
import { ManualExport } from './export-actions'

/** 내보내기 — 월별 묶음 목록과 수동 생성(03-flows 15, screens "내보내기"). 한 줄이 한 달이다. */
export default async function ExportsPage() {
  const ctx = await requireCtx()
  const { rows, missing } = await orNotFound(listExports(ctx))

  return (
    <section className="exports">
      <PageHead title={ko.exportTitle} desc={ko.exportHelp} />

      {rows.length === 0 ? <p className="empty">{ko.exportEmpty}</p> : (
        <div className="table-scroll">
          <table className="exports__table">
            <thead>
              <tr>
                <th>{ko.exportColPeriod}</th><th>{ko.exportColMade}</th><th>{ko.exportColFiles}</th>
                <th>{ko.exportColCheck}</th><th>{ko.actions}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="num">{showDate(r.period)}</td>
                  <td>
                    <span className="num">{showDate(r.generatedAt)}</span>{' '}
                    <span className="tag">{ko.exportOrigin[r.origin]}</span>
                  </td>
                  <td>
                    <ul className="exports__files">
                      {r.files.map((f) => <li key={f.name}>{ko.exportFileRows(f.name, f.rows)}</li>)}
                    </ul>
                  </td>
                  <td className="mono">{r.sha256Short} · {fileSize(r.size)}</td>
                  <td>
                    {r.canDownload && (
                      // 늘 파일로 저장된다 — 응답이 attachment 다(core/http/download.ts)
                      <a className="btn btn--sm" href={`/api/exports/${r.id}`} download>{ko.exportDownload}</a>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 수동 생성은 export 수정 — 목록만 보는 사람(조회)에게는 그리지 않는다(05-questions U3-9) */}
      {canExport(ctx) && <div className="card exports__manual">
        <h2>{ko.exportManualTitle}</h2>
        <p className="form-help">{ko.exportManualHelp}</p>
        {missing.length === 0 ? <p className="empty">{ko.exportManualNone}</p> : <ManualExport periods={missing} />}
      </div>}

      <p className="form-help">{ko.exportRetention}</p>
    </section>
  )
}
