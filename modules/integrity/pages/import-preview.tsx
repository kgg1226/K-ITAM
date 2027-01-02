import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { orNotFound, uuidOr404 } from '@/core/http/page-guard'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { showDate } from '@/core/ui/date'
import { getImportPreview } from '../service'
import { columnOf } from '../rules'
import { ko } from '../locales/ko'
import { ApplyBar } from './import-actions'
import { ImportSteps } from './import-steps'

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: ko.importTitle }

/**
 * 미리보기(03-flows 14 "미리보기와 적용"). 원본을 **지금의 원장**과 대조해 행마다 판정과 이유를
 * 보여 준다. 적용할 때 다시 대조한다 — 여기서 본 것과 그 사이 원장이 바뀌었을 수 있다.
 */
export default async function ImportPreviewPage(props: { params: Promise<{ locale: string; id: string }> }) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const id = uuidOr404((await props.params).id)
  const p = await orNotFound(getImportPreview(ctx, id))
  const ready = p.batch.status === 'READY'

  return (
    <section className="import">
      <Tabs items={tabsOf(ctx, '/import')} current="/import" locale={locale} />
      <PageHead
        title={<>{p.batch.filename} <span className="tag">{ko.importStatus[p.batch.status]}</span></>}
        desc={<Link href={`/${locale}/import`}>{ko.importBack}</Link>}
      />
      <ImportSteps current={p.batch.status === 'APPLIED' || p.batch.status === 'REVERTED' ? 4 : 3} />

      {/* 적용한 · 되돌린 묶음의 결과 줄 — 미리보기 건수 줄과 같은 자리 · 항목 · 순서 · 색(13-239, 13-387 ③) */}
      {p.result && (
        <>
          <p className="import__counts num">
            <CountSpans values={[p.batch.created, p.batch.updated, p.batch.unchanged, p.batch.conflict, p.batch.error].map((v) => v ?? 0)} />
            {' '}<span className="import__when">{ko.importResultWhen(showDate(p.batch.appliedAt), p.result.appliedBy)}</span>
          </p>
          {p.result.reverted !== null && (
            <p className="import__note">{ko.importRevertedNote(p.result.reverted, p.batch.created ?? 0)}</p>
          )}
        </>
      )}

      {ready && (
        <>
          <p className="import__counts num">
            <CountSpans values={[p.counts.created, p.counts.updated, p.counts.unchanged, p.counts.conflict, p.counts.error]} />
            {p.examples > 0 && <span className="tag">{ko.importExamples(p.examples)}</span>}
          </p>
          <ApplyBar batchId={p.batch.id} version={p.batch.version} created={p.counts.created} updated={p.counts.updated}
            conflict={p.counts.conflict} error={p.counts.error} locale={locale} />
        </>
      )}
      {p.ignored.length > 0 && (
        <div className="band band--info" role="note">
          <div>
            <b>{ko.importIgnored}</b>
            {p.ignored.map((x) => <p key={x.column}>{x.column} — {x.reason}</p>)}
          </div>
        </div>
      )}
      {p.unknown.length > 0 && <p className="form-help">{ko.importUnknown(p.unknown.join(', '))}</p>}

      {ready && (
        <div className="table-scroll">
          <table className="import__table">
            <thead><tr><th>{ko.importColRow}</th><th>{ko.importColKind}</th><th>{ko.importColDetail}</th></tr></thead>
            <tbody>
              {p.rows.map((r) => (
                <tr key={r.rowNo} className={`import__row--${r.kind.toLowerCase()}`}>
                  <td className="num">{r.rowNo}</td>
                  <td><span className={`import__kind import__kind--${r.kind.toLowerCase()}`}>{ko.importKind[r.kind]}</span></td>
                  <td>
                    {/* 이름 칸이 빈 행은 이름 자리에 자산번호가 와 같은 번호가 두 번 보였다 — 같으면 한 번만(리뷰 R-80 라 ③) */}
                    <span className="mono">{r.assetNo ?? '—'}</span>{r.label !== r.assetNo && ` ${r.label}`}
                    {r.action && <span className="tag">{r.action}</span>}
                    {r.changes.length > 0 && (
                      <ul className="import__changes">
                        {r.changes.map((c) => <li key={c.field}><b>{columnOf(c.field)}</b> {c.oldValue || ko.importBlankCell} → {c.newValue}</li>)}
                      </ul>
                    )}
                    {r.conflict && (
                      <p className="import__why">
                        {ko.importMatch[r.conflict.matchType]} — {columnOf(r.conflict.field)}: {ko.importOld} {r.conflict.oldValue ?? ko.importBlankCell} · {ko.importNew} {r.conflict.newValue}
                      </p>
                    )}
                    {r.notes.map((n) => <p key={n} className="import__why import__why--kept">{n}</p>)}
                    {r.errors.map((e) => <p key={e} className="import__why import__why--error">{e}</p>)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!ready && p.conflicts.length > 0 && (
        <>
          <h2 className="import__sub">{ko.importConflictsTitle} <span className="count">{p.conflicts.length}</span></h2>
          <ul className="import__conflicts">
            {p.conflicts.map((c) => (
              <li key={`${c.rowNo}-${c.field}`}>
                <span className="num">{c.rowNo}</span>{ko.importColRow} · {ko.importMatch[c.matchType]} — {columnOf(c.field)}: {ko.importOld} {c.oldValue ?? ko.importBlankCell} · {ko.importNew} {c.newValue}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

/** 결과 줄의 다섯 항목 — [이름, 건수, 주의색]. 충돌 · 오류만 1 이상일 때 주의색(13-239 ①). */
/** 건수 줄의 칸 — 신규 · 변경 · 그대로 · 충돌 · 오류. 1 이상일 때 충돌은 주황, 오류는 붉은색(13-387 ③). 미리보기와 결과 줄이 같다 */
function CountSpans({ values }: { values: number[] }) {
  return ko.importCountLabels.map((label, i) => {
    const n = values[i] ?? 0
    const tone = n > 0 ? (i === 3 ? 'is-warn' : i === 4 ? 'is-error' : undefined) : undefined
    return <span key={label}>{i > 0 && ' · '}{label} {tone ? <span className={tone}>{n}</span> : n}</span>
  })
}
