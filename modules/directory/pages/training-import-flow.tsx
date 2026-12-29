'use client'

import Link from 'next/link'
import { ImportFlow } from '@/core/ui/import-flow'
import type { TrainingImportApplyDto, TrainingImportPreviewDto } from '../dto'
import { ko } from '../locales/ko'

const API = '/api/directory/training-import'

/**
 * 교육 이수 가져오기(03-flows 34) — 진행 화면은 공통 틀(core/ui/import-flow, 리뷰 R-321). 건수 줄은 오류만 붉은색, 미등록은 무채색(13-387 ③).
 */
export function TrainingImportFlow({ locale, columns, filename }: { locale: string; columns: string[]; filename: string }) {
  return (
    <ImportFlow<TrainingImportPreviewDto, TrainingImportApplyDto>
      id="training"
      block="people"
      api={API}
      template={
        <section className="card import-flow__card people-import__card" aria-labelledby="training-template-title">
          <h2 id="training-template-title">{ko.peopleTemplateTitle}</h2>
          <p className="form-help">{ko.peopleTemplateCols(columns.length)}</p>
          <div className="import__colchips">{columns.map((c) => <span key={c}>{c}</span>)}</div>
          <ul className="import__notes">{ko.trainingTemplateNotes.map((n) => <li key={n}>{n}</li>)}</ul>
          <div className="import__download">
            <a className="btn" href={`${API}/template`} download>{ko.peopleTemplateDownload}</a>
            <span className="form-help mono">{filename}</span>
          </div>
        </section>
      }
      limit={ko.peopleUploadLimit}
      stale={ko.trainingPreviewStale}
      counts={(p) => ko.trainingPreviewLabels.map((label, i) => ({
        label, value: [p.counts.done, p.counts.unknown, p.counts.error][i]!, tone: i === 2 ? 'error' : undefined,
      }))}
      problems={(p) => p.errors}
      ready={(p) => p.counts.done}
      skip={(p) => [{ label: ko.trainingPreviewLabels[2], n: p.counts.error }]}
      unit={ko.trainingUnit}
      done={(r) => (
        <>
          <p role="status">{ko.trainingApplied(r.counts.done)}</p>
          {r.checked && <p className="form-help">{ko.trainingChecked}</p>}
          <Link className="btn" href={`/${locale}/people`}>{ko.peopleImportBack}</Link>
        </>
      )}
    />
  )
}
