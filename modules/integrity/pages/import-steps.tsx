import { StepList } from '@/core/ui/step-list'
import { importFlowText } from '@/core/locales/ko'

/**
 * 가져오기의 진행 단계 네 칸(screens "CSV 가져오기", 2026-11-23 U-21). 올리기 화면은 1, 미리보기는 3, 적용 · 되돌린 묶음은 4 가
 * 켜진다. 모양 · 단계 이름은 core 의 `StepList` · `importFlowText` — 다섯 종류가 같다(13-387 ③).
 */
export function ImportSteps({ current }: { current: 1 | 2 | 3 | 4 }) {
  return <StepList labels={importFlowText.steps} current={current} label={importFlowText.stepsLabel} />
}
