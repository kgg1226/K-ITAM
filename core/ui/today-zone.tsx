'use client'

import { useId, useState } from 'react'
import { zoneFold, type TodayCell } from '@/core/domain/today'
import { TodayCard } from '@/core/ui/today-card'

/**
 * 오늘 할 일 구역 한 줄(13-376 ① ⑥) — 왼쪽에 구역 이름(12px `--tx3`), 오른쪽에 항목 칸. 6개까지 보이고, 넘으면 일곱째 자리 "+n" 버튼을
 * 누르면 그 구역이 펼쳐진다(13-358 숫자 펼침과 같은 aria-expanded · ▸/▾, 처음엔 접힘)
 */
export function TodayZoneRow({ zone, name, cells, failText, moreText }: {
  zone: string
  name: string
  cells: TodayCell[]
  failText: string
  /** "+n" 글 — 서버가 만들어 넘긴다(함수는 클라이언트로 넘길 수 없다). 6개 이하면 null */
  moreText: string | null
}) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const { head } = zoneFold(cells)
  const shown = open ? cells : head
  return (
    <section className="today__zone" data-zone={zone} aria-labelledby={`${id}-name`}>
      <h2 className="today__name" id={`${id}-name`}>{name}</h2>
      <div className="today__cells" id={`${id}-cells`}>
        {shown.map((c, i) =>
          c.kind === 'fail'
            ? <p key={i} className="today-card today-card--fail" role="status">{failText}</p>
            : <TodayCard key={i} tone={c.item.tone ?? null} label={c.item.label} count={c.item.count} sub={c.item.sub}
                href={c.item.href} numWarn={c.item.numWarn} title={c.item.title} />,
        )}
        {moreText !== null && (
          <button type="button" className="today-card today__more" aria-expanded={open} aria-controls={`${id}-cells`} onClick={() => setOpen(!open)}>
            <span className="today__more-num">{moreText}</span>
            <span aria-hidden="true">{open ? '▾' : '▸'}</span>
          </button>
        )}
      </div>
    </section>
  )
}
