export type PersonStatus = 'ACTIVE' | 'ON_LEAVE' | 'LEFT'
export type Grade = 1 | 2 | 3
export type Cia = { c: Grade; i: Grade; a: Grade }

export type JobRoleDto = {
  id: string
  version: number
  name: string
  cia: Cia
  order: number
  /** 이 직무를 쓰는 임직원 수. 지우기 전에 보여준다. */
  peopleCount: number
}

export type PersonDto = {
  id: string
  version: number
  email: string
  name: string
  orgId: string | null
  orgName: string | null
  jobRoleId: string | null
  jobRoleName: string | null
  status: PersonStatus
  retainUntil: string | null
  /** 보유 중인 자산 수. 퇴사 처리를 막는 근거가 된다. */
  assetCount: number
  /** 파기했나 — 이름 · 이메일이 가려진 줄이다(03-flows 18). */
  disposed: boolean
  /** 지금 파기할 수 있나 — 퇴사 · 보유기간이 지남 · 아직 파기하지 않음. 판단은 service 한 곳에서 한다. */
  disposable: boolean
}

export type OrgDto = {
  id: string
  version: number
  parentId: string | null
  name: string
  sortOrder: number
  /** 이 조직에 직접 소속된 임직원 수. */
  peopleCount: number
}

export type OrgNodeDto = OrgDto & { children: OrgNodeDto[] }

/** 등급을 바꾸기 전에 보여줄 영향 범위. */
export type GradeImpactDto = {
  jobRoleId: string
  /** ciaSource 가 INHERITED 이고 이 직무를 물려받은 자산 수 */
  affected: number
}
