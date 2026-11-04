export type Role = 'USER' | 'ADMIN' | 'SUPERADMIN'

export type Ctx = {
  userId: string
  role: Role
  /** 임직원 레코드와 연결된 계정만 값이 있다. 자기 자산 판정에 쓴다. */
  personId: string | null
}
