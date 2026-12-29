'use client'

import Link from 'next/link'
import { ImportCountLine, ImportFlow, type ImportCount } from '@/core/ui/import-flow'
import type { PurchaseImportApplyDto, PurchaseImportPreviewDto } from '../dto'
import { ko } from '../locales/ko'

const API = '/api/cost/purchase-import'
const m = ko.purchaseImport
type Counts = PurchaseImportPreviewDto['counts']

/** 건수 줄 · 결과 줄 — 같은 항목 · 순서(변경 · 그대로 · 계약 연동 · 오류, 13-239). 오류만 붉은색, 계약 연동은 무채색(13-387 ③) */
function countsOf(c: Counts): ImportCount[] {
  const values = [c.updated, c.unchanged, c.contract, c.error]
  return m.labels.map((label, i) => ({ label, value: values[i]!, tone: i === 3 ? 'error' : undefined }))
}

/**
 * 구매 정보 가져오기(03-flows 14-2) — 진행 화면은 공통 틀(core/ui/import-flow, 리뷰 R-321). 여기서는 예시 파일 칸 · 건수 항목 · 결과 줄만 정한다.
 */
export function PurchaseImportFlow({ locale, columns, unread, blank, filename }: {
  locale: string; columns: string[]; unread: string[]; blank: number; filename: string
}) {
  return (
    <ImportFlow<PurchaseImportPreviewDto, PurchaseImportApplyDto>
      id="purchase"
      api={API}
      template={
        <section className="card import-flow__card purchase-import__card" aria-labelledby="purchase-template-title">
          <h2 id="purchase-template-title">{m.templateTitle}</h2>
          <p className="form-help">{m.templateCols(columns.length)} · {m.templateBlank(blank)}</p>
          <div className="import__colchips">
            {columns.map((c) => (
              <span key={c}>{c}{unread.includes(c) && <small className="import-flow__opt"> · {m.templateRead}</small>}</span>
            ))}
          </div>
          <div className="import__download">
            <a className="btn" href={`${API}/template`} download>{m.templateDownload}</a>
            <span className="form-help mono">{filename}</span>
          </div>
        </section>
      }
      limit={m.uploadLimit}
      stale={m.previewStale}
      counts={(p) => countsOf(p.counts)}
      problems={(p) => p.errors}
      ready={(p) => p.counts.updated}
      skip={(p) => [{ label: m.labels[3], n: p.counts.error }]}
      unit={m.unit}
      done={(r) => (
        <>
          <div role="status"><ImportCountLine block="purchase" items={countsOf(r.counts)} /></div>
          <Link className="btn" href={`/${locale}/costs`}>{m.back}</Link>
        </>
      )}
    />
  )
}
