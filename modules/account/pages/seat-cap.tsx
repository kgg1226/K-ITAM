'use client'

import Link from 'next/link'
import { ko } from '../locales/ko'

/** 넘는 플랜 한 줄 — `seatOverAfter`(core/domain/seat.ts)가 넘는다고 낸 플랜의 지금 쓰는 시트 · 상한과, 고칠 수 있는 사람에게만 주는 플랜 수정 칸 주소 */
export type SeatCapLine = {
  key: string
  /** 줄 머리의 이름 — 플랜 이름, 여러 소프트웨어면 "소프트웨어 · 플랜" */
  name: string
  used: number
  total: number
  /** [시트 추가] — `software` 수정 권한이 있을 때만(03-decisions 13-223) */
  addHref?: string
}

/**
 * **시트 상한 — 넘는 할당은 막는다**(screens 소프트웨어 상세 "시트 상한", 03-decisions 13-222 ⑩ · 13-223, 리뷰 R-123).
 * 할당하면 상한을 넘게 될 때 할당 칸에 넘는 플랜마다 한 줄 — 글 없이 "{플랜} {사용}/{상한}" 이고 숫자만 위험색(붉은색)이다.
 * 같은 뜻은 숫자의 `aria-label`("… 상한 초과로 할당 불가")로 말하고, 줄은 `role="alert"` 로 알린다. 제목 · 설명 · 비용 문장은 없다.
 * 숫자에 `role="img"` 를 준다 — 역할 없는 `span` 의 `aria-label` 은 읽히지 않는다(Modern Web Guidance "accessibility" — 이름은 widget ·
 * landmark · img 역할에만). 할당을 못 하는 상태라 진행을 막으므로 알림은 `role="alert"`(같은 안내서 "Live Region Urgency").
 * 할당 단추를 끄는 것은 부르는 쪽이 한다. 할당 묶음 · 임직원 상세의 라이선스 부여 · 요청 상자가 이 조각 하나를 쓴다.
 */
export function SeatCapLines({ lines }: { lines: SeatCapLine[] }) {
  if (lines.length === 0) return null
  return (
    <div className="seat-cap" role="alert">
      <ul className="seat-cap__lines">
      {lines.map((l) => (
          <li key={l.key} className="seat-cap__line">
          <span>{l.name}</span>{' '}
          <span className="seat-cap__num" role="img" aria-label={ko.seatCapLabel(l.name, l.used, l.total)}>{l.used}/{l.total}</span>
          {l.addHref && <Link className="btn btn--sm" href={l.addHref}>{ko.seatAdd}</Link>}
        </li>
      ))}
      </ul>
    </div>
  )
}
