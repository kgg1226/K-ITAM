import type { PanelProps } from '@/core/slots'
import { getJobDefaults } from '../service'
import { ko } from '../locales/ko'
import { JobDefaultsEditor } from './job-defaults-editor'

/**
 * 직무 화면의 기본 라이선스 조각(screens.md "직무 및 보안 등급", 시안 `JobGrade.png`, 단계 U-8). `job.detail` 자리 — 고른 직무를
 * `subjectId` 로 받는다. 소프트웨어 · 플랜 목록과 "기본 라이선스 수정", 없으면 "기본 라이선스가 없습니다. [기본 라이선스 추가]".
 * 편집은 `job_grade` 수정(07-permissions). 전사 공통 소프트웨어는 고르는 목록에 꺼진 줄로 있다(03-decisions 13-92).
 */
export default async function JobDefaults({ ctx, subjectId }: PanelProps) {
  if (!subjectId) return null
  const d = await getJobDefaults(ctx, subjectId)
  return (
    <section className="job-defaults" aria-labelledby="job-defaults-title">
      <h2 id="job-defaults-title">{ko.jobDefaultsTitle(d.jobName)}</h2>
      <JobDefaultsEditor dto={d} />
      <p className="form-help">{ko.jobDefaultsAuto}</p>
      <p className="form-help">{ko.jobDefaultsWideNote}</p>
    </section>
  )
}
