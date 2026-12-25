import { CHANGE_WORK_LEGEND, changeWorkGroup } from '@/core/domain/change-words'
import { frameText } from '@/core/locales/ko'

/**
 * **작업명 꼬리표**(design-system "작업명 꼬리표", 03-decisions 13-70 · 13-100 · 13-101, 리뷰 R-44) — 변경 이력 · 자산 상세 이력의 작업 칸.
 * 상태 꼬리표와 같은 알약이고 색은 묶음 다섯이다(만듦 초록 · 고침 파랑 · 옮김 보라 · 없앰 빨강 · 그 밖 회색). 누를 수 없다(꼬리표 — 06-glossary).
 * 색은 뜻을 거들 뿐이다 — 작업명 글자가 늘 함께 있다(색만으로 뜻을 전하지 않는다, WCAG 1.4.1).
 */
export function WorkTag({ work, className }: { work: string; className?: string }) {
  const cls = `tag tag--work tag--work-${changeWorkGroup(work)}${className ? ` ${className}` : ''}`
  return <span className={cls}>{work}</span>
}

/** 작업 색 범례 — 묶음 다섯을 같은 꼬리표로(변경 이력 머리 줄, 그림 U6) */
export function WorkLegend() {
  return (
    <ul className="work-legend" aria-label={frameText.workLegend}>
      {CHANGE_WORK_LEGEND.map((g) => (
        <li key={g.group}><span className={`tag tag--work tag--work-${g.group}`}>{g.label}</span></li>
      ))}
    </ul>
  )
}
