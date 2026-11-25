import { ko } from '../locales/ko'

/**
 * 가져오기의 진행 단계 네 칸(screens "CSV 가져오기", 2026-11-23 U-21). 올리기 화면은 1, 미리보기는 3, 적용 · 되돌린 묶음은 4 가
 * 켜진다. 지금 단계는 `aria-current="step"` 으로 읽힌다.
 */
export function ImportSteps({ current }: { current: 1 | 2 | 3 | 4 }) {
  return (
    <ol className="import__steps" aria-label="진행 단계">
      {ko.importSteps.map((label, i) => (
        <li key={label} className={i + 1 === current ? 'on' : undefined} aria-current={i + 1 === current ? 'step' : undefined}>
          <b aria-hidden="true">{i + 1}</b>{label}
        </li>
      ))}
    </ol>
  )
}
