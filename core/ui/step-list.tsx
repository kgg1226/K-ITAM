/**
 * 진행 단계 칸(screens "CSV 가져오기", 2026-11-23 U-21) — 자산 가져오기와 임직원 가져오기(03-flows 14-1)가 같은 모양을 쓴다.
 * 지금 단계는 `aria-current="step"` 으로 읽힌다. 단계 이름은 부르는 모듈의 locale 에서 받는다.
 */
export function StepList({ labels, current, label }: { labels: readonly string[]; current: number; label: string }) {
  return (
    <ol className="import__steps" aria-label={label}>
      {labels.map((name, i) => (
        <li key={name} className={i + 1 === current ? 'on' : undefined} aria-current={i + 1 === current ? 'step' : undefined}>
          <b aria-hidden="true">{i + 1}</b>{name}
        </li>
      ))}
    </ol>
  )
}
