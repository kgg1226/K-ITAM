import type { PanelProps } from '@/core/slots'
import { listJobDefaultChoices } from '../service'
import { JobDefaultsPick } from './job-defaults-pick'

/**
 * 직무 추가 칸의 기본 라이선스 조각(core 의 자리 `job.new`, 03-decisions 13-59 · 13-93). 고를 수 있는 사람(`job_grade` 수정)에게만
 * 등록돼 있다(`slot.ts` 의 `can`). 고를 거리는 직무 화면의 기본 라이선스 칸과 같다(`listJobDefaultChoices`).
 */
export default async function JobNewDefaults({ ctx }: PanelProps) {
  return <JobDefaultsPick choices={await listJobDefaultChoices(ctx)} />
}
