'use client'

import { useId, useState } from 'react'
import Link from 'next/link'
import type { AssignChoicesDto } from '../dto'
import { ko } from '../locales/ko'
import { AssignBlock } from './assign-block'
import type { PlanPriceOpt } from './seat-over-box'

type SoftwareOpt = { id: string; name: string; plans: ({ id: string; name: string; used?: number; seatTotal?: number | null; isDefault?: boolean } & PlanPriceOpt)[] }

/**
 * 계정 관리 머리 "계정 할당" 으로 여는 할당 칸(03-decisions 13-47, screens "계정 관리"). 주소 `?new=1` 이 열고
 * `closeHref`(그 값을 뺀 주소)가 닫는다 — 소프트웨어 목록의 "소프트웨어 추가" 와 같은 방식이다.
 *
 * **소프트웨어 → 플랜 → 사용자** 순서. 소프트웨어를 고르기 전에는 플랜 · 사용자 칸이 없다. 고르면 소프트웨어 목록 ·
 * 상세와 **같은 할당 묶음**(`AssignBlock`)을 플랜 먼저(`planFirst`)로 연다. 소프트웨어를 바꾸면 묶음을 새로 그려
 * 고른 플랜 · 사람을 비운다 — 다른 소프트웨어에 그대로 붙지 않게(소프트웨어 목록의 할당 영역과 같다).
 */
export function AssignNew({ software, choices, closeHref }: {
  software: SoftwareOpt[]
  choices: AssignChoicesDto
  closeHref: string
}) {
  const uid = useId()
  const [softwareId, setSoftwareId] = useState('')
  const chosen = software.find((s) => s.id === softwareId)

  return (
    <section className="accounts__new" aria-labelledby={`${uid}-title`}>
      <div className="accounts__new-head">
        <h2 id={`${uid}-title`}>{ko.assign}</h2>
        <Link className="icon-btn" href={closeHref} scroll={false} aria-label={ko.assignNewClose}>×</Link>
      </div>
      <div className="inline-form">
        <div>
          <label htmlFor={`${uid}-sw`}>{ko.colSoftware}</label>
          <select id={`${uid}-sw`} value={softwareId} onChange={(e) => setSoftwareId(e.target.value)}>
            <option value="">{ko.pickSoftwareFirst}</option>
            {software.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </div>
        {!chosen && <Link className="btn" href={closeHref} scroll={false}>{ko.cancel}</Link>}
      </div>
      {chosen ? (
        <AssignBlock key={chosen.id} softwareId={chosen.id} plans={chosen.plans} choices={choices} closeHref={closeHref} planFirst />
      ) : (
        <p className="form-help">{ko.assignNewHelp}</p>
      )}
    </section>
  )
}
