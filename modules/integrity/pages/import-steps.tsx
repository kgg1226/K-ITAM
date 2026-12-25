import { StepList } from '@/core/ui/step-list'
import { ko } from '../locales/ko'

/**
 * 가져오기의 진행 단계 네 칸(screens "CSV 가져오기", 2026-11-23 U-21). 올리기 화면은 1, 미리보기는 3, 적용 · 되돌린 묶음은 4 가
 * 켜진다. 모양은 core 의 `StepList` — 임직원 가져오기(directory)도 같은 것을 쓴다.
 */
export function ImportSteps({ current }: { current: 1 | 2 | 3 | 4 }) {
  return <StepList labels={ko.importSteps} current={current} label={ko.importStepsLabel} />
}
