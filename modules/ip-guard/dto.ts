// 접근 통제 화면이 주고받는 값. 시각은 전부 한국 시각 문자열로 내려보낸다.

/** IP 제한의 상태. 유예 중(`PENDING`)은 켜져 있지만 15분 안에 확인하지 않으면 꺼진다(03-flows 2). */
export type IpGuardState = 'OFF' | 'PENDING' | 'ON'

export type IpAllowDto = {
  id: string
  cidr: string
  note: string | null
  /** 추가한 사람의 이름. 계정이 지워졌으면 null. */
  createdBy: string | null
  createdAt: string
}

export type IpGuardDto = {
  state: IpGuardState
  /** 유예가 끝나는 시각. `PENDING` 일 때만 있다. */
  pendingUntil: string | null
  confirmedAt: string | null
  /** 낙관적 잠금. 켜기·끄기·확인이 이 값을 함께 보낸다(rulebook 02-data). */
  version: number
  /** 지금 이 화면을 연 요청의 출처 IP. 모르면 null — 그때는 켤 수 없다. */
  currentIp: string | null
  currentIpAllowed: boolean
  /** 추가 칸에 미리 채울 값. 현재 IP 에 `/32` 를 붙인 것(03-flows 2 "현재 IP 자동 입력"). */
  suggestedCidr: string | null
  /** 제한 대상의 수 — 최고 관리자와 지정 대상(03-decisions 7-8). 지정은 최고 관리자 설정 › 사용자별 권한에서 한다. */
  restricted: { superadmins: number; listed: number }
  entries: IpAllowDto[]
}

export type LoginResultDto = 'SUCCESS' | 'FAIL' | 'BLOCKED'

export type LoginLogRowDto = {
  id: string
  at: string
  /** 계정 이메일. 등록되지 않은 아이디면 가린 값(`@` 앞 3글자 + `***` — 03-decisions 13-30). 입력한 원문은 싣지 않는다 */
  account: string | null
  ip: string
  result: LoginResultDto
  failReason: string | null
  /** 브라우저·OS 이름. 성공한 로그인만 있다. */
  device: string | null
  newDevice: boolean
}

/**
 * 즉시 내보내기의 로그인 이력 한 줄(03-flows 15 "즉시 내보내기", 03-decisions 13-30). **입력한 아이디 원문 칸이 없다** —
 * 가린 값만 있다. 등록된 계정의 이름 · 이메일은 부르는 쪽(evidence)이 `userId` 로 붙이고 가림 스위치를 따른다.
 */
export type LoginLogExportDto = {
  /** KST 'YYYY-MM-DD HH:mm' */
  at: string
  /** 화면과 같은 말 — 성공 · 실패 · 거부 */
  result: string
  /** 화면과 같은 말. 없으면 null */
  failReason: string | null
  userId: string | null
  /** 입력한 아이디를 가린 값(`maskLogin`). 없으면 null */
  maskedId: string | null
  ip: string
  device: string | null
  newDevice: boolean
}

export type BlockDto = {
  id: string
  ip: string
  reason: string
  /** 시도가 겨눈 계정. 그 계정을 막지는 않는다(03-flows 3). */
  target: string | null
  blockedAt: string
  permanent: boolean
  releasedBy: string | null
  releasedAt: string | null
  version: number
}
