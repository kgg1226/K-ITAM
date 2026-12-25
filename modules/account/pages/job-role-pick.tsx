'use client'

import { useId, useState } from 'react'
import type { JobRolePickDto } from '../dto'
import { ko } from '../locales/ko'

/**
 * 직무로 고르기. **직무를 그룹으로 쓴다**(04-usage-feedback 17) — 할당 묶음과 계정 표가 함께 쓴다.
 * 고르면 `onPick` 에 직무를 넘길 뿐이다. 무엇을 체크할지는 부르는 쪽이 정한다(사람 또는 계정).
 * 직무로 들어오지 않는 것의 수는 부르는 쪽이 `outside` 로 적는다.
 */
export function JobRolePick({
  jobRoles, onPick, outside, compact = false,
}: {
  jobRoles: JobRolePickDto[]
  onPick: (role: JobRolePickDto) => void
  outside: string
  /**
   * 할당 칸 위 한 줄(13-367 ⑤) — 이름표 없이 직무 선택 칸과 회색 텍스트 버튼 "직무로 선택". 칸의 보조 기술용 이름은 같은 글
   */
  compact?: boolean
}) {
  const uid = useId()
  const [roleId, setRoleId] = useState('')
  const role = jobRoles.find((r) => r.jobRoleId === roleId)

  return (
    <div className={compact ? 'role-pick role-pick--compact' : 'role-pick'}>
      {jobRoles.length === 0 ? (
        <span className="role-pick__empty">{ko.noJobRole}</span>
      ) : compact ? (
        <>
          <select id={uid} aria-label={ko.pickByJobRole} className="input role-pick__select" value={roleId} onChange={(e) => setRoleId(e.target.value)}>
            <option value="">{ko.jobRolePlaceholder}</option>
            {jobRoles.map((r) => (
              <option key={r.jobRoleId} value={r.jobRoleId}>{ko.jobRoleOption(r.name, r.activePersonIds.length)}</option>
            ))}
          </select>
          <button type="button" className="btn-link assign__tool" disabled={!role} onClick={() => role && onPick(role)}>
            {ko.pickByJobRole}
          </button>
        </>
      ) : (
        <>
          <label htmlFor={uid}>{ko.pickByJobRole}</label>
          {/* 모양은 조각 자기 클래스 하나(design-system "입력" `.input`) — 화면마다 두면 빠뜨린 자리(계정 탭)가 브라우저 기본 모양이었다(리뷰 R-90 나) */}
          <select id={uid} className="input role-pick__select" value={roleId} onChange={(e) => setRoleId(e.target.value)}>
            <option value="">{ko.jobRolePlaceholder}</option>
            {jobRoles.map((r) => (
              <option key={r.jobRoleId} value={r.jobRoleId}>
                {ko.jobRoleOption(r.name, r.activePersonIds.length)}
              </option>
            ))}
          </select>
          <button type="button" className="btn" disabled={!role} onClick={() => role && onPick(role)}>
            {ko.pickJobRole}
          </button>
        </>
      )}
      {outside && <p className="form-help role-pick__outside">{outside}</p>}
    </div>
  )
}
