'use client'

import { useId, useState } from 'react'
import type { JobDefaultChoiceDto } from '../dto'
import { ko } from '../locales/ko'

/** 고른 소프트웨어 → 플랜(빈 값은 첫 플랜). 열쇠가 있으면 고른 것이다 */
export type PickedDefaults = Record<string, string>

/**
 * 기본 라이선스 고를 거리 목록 하나(screens "직무 및 보안 등급 — 기본 라이선스" · "직무 추가 칸의 기본 라이선스").
 * 직무 화면의 "기본 라이선스 수정" 과 직무 추가 칸이 같은 목록을 쓴다 — 두 곳의 줄 모양이 어긋나지 않게.
 *
 * - **등록된 소프트웨어 전부**(계약 · 비용과 상관없다, 03-decisions 13-59). 소프트웨어마다 체크칸 · 플랜 고르기(비우면 첫 플랜).
 * - **전사 공통은 꺼진 줄**(13-92) — "전사 공통" 꼬리표와 까닭을 적고 체크칸을 끈다. 까닭은 `aria-describedby` 로 이어
 *   화면 읽기 프로그램이 꺼진 칸에서 읽는다. 저장은 서버도 막는다.
 */
export function JobDefaultsChoiceList({ choices, picked, onChange, busy = false }: {
  choices: JobDefaultChoiceDto[]
  picked: PickedDefaults
  onChange: (next: PickedDefaults) => void
  busy?: boolean
}) {
  const uid = useId()
  function toggle(id: string) {
    const next = { ...picked }
    if (id in next) delete next[id]
    else next[id] = ''
    onChange(next)
  }
  return (
    <ul className="job-defaults__list">
      {choices.map((s) => {
        const why = `${uid}-${s.id}-wide`
        return (
          <li key={s.id} className={s.companyWide ? 'is-off' : undefined}>
            <label className="inline-check">
              <input
                type="checkbox" checked={!s.companyWide && s.id in picked} disabled={busy || s.companyWide}
                aria-describedby={s.companyWide ? why : undefined} onChange={() => toggle(s.id)}
              />
              {s.name}
              {s.companyWide && <span className="tag tag--quiet">{ko.jobDefaultsWideTag}</span>}
            </label>
            {s.companyWide ? (
              <span id={why} className="job-defaults__why">{ko.jobDefaultsWideWhy}</span>
            ) : s.plans.length === 0 ? null : (
              <select
                aria-label={`${s.name} ${ko.colPlan}`} disabled={busy || !(s.id in picked)}
                value={picked[s.id] ?? ''} onChange={(e) => onChange({ ...picked, [s.id]: e.target.value })}
              >
                <option value="">{ko.jobDefaultsNoPlan}</option>
                {s.plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/** 고른 것을 서버가 받는 모양으로 — 플랜을 비우면 `null`(첫 플랜) */
export const pickedItems = (picked: PickedDefaults) =>
  Object.entries(picked).map(([softwareId, planId]) => ({ softwareId, planId: planId || null }))

/**
 * 직무 추가 칸 안의 기본 라이선스 고르기(core 의 조각 자리 `job.new`, 03-decisions 13-93, 기준 그림 U4). 직무 추가 폼 안에 그려지고,
 * 고른 것을 **`extra.account` 이름의 숨은 칸**에 실어 둔다 — 직무 화면(directory)은 이 칸을 열어 보지 않고 함께 보내며, 직무를 만든
 * 같은 트랜잭션에서 account 의 갈고리가 쓴다. 하나라도 막히면 직무도 만들어지지 않는다.
 */
export function JobDefaultsPick({ choices }: { choices: JobDefaultChoiceDto[] }) {
  const [picked, setPicked] = useState<PickedDefaults>({})
  const n = Object.keys(picked).length
  return (
    <fieldset className="job-defaults job-defaults--new">
      <legend>
        {ko.jobNewDefaultsLegend} <span className="job-defaults__sub">— {ko.jobNewDefaultsHelp}</span>
      </legend>
      {choices.length === 0 ? (
        <p className="job-defaults__empty">{ko.swEmpty}</p>
      ) : (
        <JobDefaultsChoiceList choices={choices} picked={picked} onChange={setPicked} />
      )}
      <p className="form-help">{ko.jobNewDefaultsAll}</p>
      <p className="job-defaults__sum" aria-live="polite">{ko.jobNewDefaultsSum(n)}</p>
      <input type="hidden" name="extra.account" value={JSON.stringify(pickedItems(picked))} />
    </fieldset>
  )
}
