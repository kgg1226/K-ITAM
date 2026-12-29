'use client'

import Link from 'next/link'
import { ImportFlow } from '@/core/ui/import-flow'
import type { PeopleImportApplyDto, PeopleImportPreviewDto } from '../dto'
import { ko } from '../locales/ko'

const API = '/api/directory/people/import'

/**
 * 임직원 가져오기(03-flows 14-1) — 진행 화면은 공통 틀(core/ui/import-flow, 리뷰 R-321)이고, 여기서는 예시 파일 칸 · 건수 항목 · 결과 글만 정한다.
 * 건수 줄은 오류만 붉은색(13-387 ③).
 */
export function PeopleImportFlow({ locale, columns, optional, filename }: {
  locale: string; columns: string[]; optional: string[]; filename: string
}) {
  return (
    <ImportFlow<PeopleImportPreviewDto, PeopleImportApplyDto>
      id="people"
      api={API}
      template={
        <section className="card import-flow__card people-import__card" aria-labelledby="people-template-title">
          <h2 id="people-template-title">{ko.peopleTemplateTitle}</h2>
          <p className="form-help">{ko.peopleTemplateCols(columns.length)}</p>
          <div className="import__colchips">
            {columns.map((c) => (
              <span key={c}>{c}{optional.includes(c) && <small className="import-flow__opt"> · {ko.peopleTemplateOptional}</small>}</span>
            ))}
          </div>
          <ul className="import__notes">{ko.peopleTemplateNotes.map((n) => <li key={n}>{n}</li>)}</ul>
          <div className="import__download">
            <a className="btn" href={`${API}/template`} download>{ko.peopleTemplateDownload}</a>
            <span className="form-help mono">{filename}</span>
          </div>
        </section>
      }
      limit={ko.peopleUploadLimit}
      stale={ko.peoplePreviewStale}
      counts={(p) => ko.peoplePreviewLabels.map((label, i) => ({
        label, value: [p.counts.created, p.counts.updated, p.counts.unchanged, p.counts.error][i]!, tone: i === 3 ? 'error' : undefined,
      }))}
      problems={(p) => p.errors}
      ready={(p) => p.counts.created + p.counts.updated}
      skip={(p) => [{ label: ko.peoplePreviewLabels[3], n: p.counts.error }]}
      unit={ko.peopleUnit}
      done={(r) => (
        <>
          <p role="status">{ko.peopleApplied(r.counts.created, r.counts.updated)}</p>
          <Link className="btn" href={`/${locale}/people`}>{ko.peopleImportBack}</Link>
        </>
      )}
    />
  )
}
