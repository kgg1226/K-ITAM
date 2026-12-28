// 계정 할당 요청 하나. 할당 묶음 둘(사람 여럿 × 플랜 하나, 사람 하나 × 소프트웨어 여럿)이 함께 쓴다 —
// 요청 모양을 두 곳에 따로 적으면 한쪽만 바뀐다. 할당 요청을 보내는 곳은 account 의 화면뿐이다
// (03-flows 10 "여러 건을 한 번에", tests/arch 가 지킨다).
import type { JobRolePeopleDto } from '../dto'
import { ko } from '../locales/ko'

export type AssignRequest = {
  softwareId: string
  planId: string | null
  personId: string
  isAdmin: boolean
  consumesSeat: boolean
  loginId: string | null
}

export type AssignOutcome = { ok: true } | { ok: false; message: string }

/**
 * 한 건을 보낸다. 한 건이 트랜잭션 하나다 — 묶어 보내지 않는다. 열 건을 한 번에 묶으면
 * 한 건(같은 플랜 중복, 퇴사자) 때문에 아홉 건도 들어가지 않는다.
 */
export async function sendAssign(req: AssignRequest): Promise<AssignOutcome> {
  const res = await fetch('/api/account/accounts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...req, isShared: false, sharedAccountResponsibleId: null }),
  })
  if (!res.ok) {
    const j = await res.json().catch(() => ({ message: ko.failed }))
    return { ok: false, message: j.message ?? ko.failed }
  }
  return { ok: true }
}

/** 할당 칸 "직무로 선택" 이 칩으로 더할 그 직무의 재직자(13-367 ⑤). 실패하면 null */
export async function fetchJobRolePeople(jobRoleId: string, softwareId: string): Promise<JobRolePeopleDto['rows'] | null> {
  const res = await fetch(`/api/account/job-role-people?jobRoleId=${encodeURIComponent(jobRoleId)}&softwareId=${encodeURIComponent(softwareId)}`)
  if (!res.ok) return null
  return ((await res.json()) as JobRolePeopleDto).rows
}
