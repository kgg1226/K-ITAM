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
  jobRoles, onPick, outside,
}: {
  jobRoles: JobRolePickDto[]
  onPick: (role: JobRolePickDto) => void
  outside: string
}) {
  const uid = useId()
  const [roleId, setRoleId] = useState('')
  const role = jobRoles.find((r) => r.jobRoleId === roleId)

  return (
    <div className="role-pick">
      {jobRoles.length === 0 ? (
        <span className="role-pick__empty">{ko.noJobRole}</span>
      ) : (
        <>
          <label htmlFor={uid}>{ko.pickByJobRole}</label>
          <select id={uid} value={roleId} onChange={(e) => setRoleId(e.target.value)}>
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
