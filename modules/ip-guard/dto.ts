// 접근 통제 화면이 주고받는 값. 시각은 전부 한국 시각 문자열로 내려보낸다.

import type { UnknownColumn } from '@/core/domain/csv/header'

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
  /** 제한 대상의 수 — 최고 관리자와 지정 대상(03-decisions 7-8). 지정은 왼쪽 메뉴 계정(사용자별 권한)에서 한다. */
  restricted: { superadmins: number; listed: number }
  entries: IpAllowDto[]
}

export type LoginResultDto = 'SUCCESS' | 'FAIL' | 'BLOCKED'

/**
 * 로그인 이력 화면의 결과 꼬리표(06-glossary "로그인 이력의 결과 꼬리표", 03-decisions 13-42). 결과 · 까닭 · 입력한 아이디가 등록된
 * 계정인지로 정한다. `BLOCKED` 는 까닭을 모르는 거부(지금은 생기지 않는다 — 거부 까닭은 둘뿐이다).
 */
export type LoginTagDto =
  | 'SUCCESS' | 'WRONG_PASSWORD' | 'UNKNOWN_ID' | 'IP_NOT_ALLOWED' | 'ACCOUNT_LOCKED' | 'BLOCKED'
  /** 회사 계정 로그인 거절 사유(03-flows 32, 03-decisions 13-282 ②) — 명단 밖 · 휴직 · 퇴사, 회사 계정 설치처의 일반 사용자 비밀번호 로그인 */
  | 'COMPANY_EMAIL_UNVERIFIED' | 'COMPANY_SUPERADMIN' | 'COMPANY_NOT_LISTED' | 'COMPANY_ON_LEAVE' | 'COMPANY_LEFT' | 'COMPANY_LOGIN_REQUIRED'
  /** 멀티 디바이스(13-348 · 리뷰 R-292) — 등록 안 된 기기 거절, 앱이 세션을 끝낸 줄 셋(`ENDED`) */
  | 'DEVICE_NOT_REGISTERED' | 'SIGNED_IN_ELSEWHERE' | 'DEVICE_REVOKED' | 'ENDED_LOCKED'

/** 결과 버튼 · 요약 카드의 값(13-41 · 13-42) — 성공 · 비밀번호 틀림(실패 전부) · 허용되지 않은 IP · 잠김 */
export type LoginFilterDto = 'SUCCESS' | 'FAIL' | 'IP_NOT_ALLOWED' | 'ACCOUNT_LOCKED'

export type LoginLogRowDto = {
  id: string
  at: string
  /**
   * 등록된 계정의 이름 · 이메일 — 로그인한(또는 거부된) 계정이거나, 실패 줄에서 입력한 아이디가 지금 있는 로그인 계정과 같을 때.
   * 없으면 `maskedId` 를 본다.
   */
  account: { name: string; email: string } | null
  /**
   * **등록되지 않은 아이디를 가린 값**(`@` 앞 3글자 + `***`, 03-decisions 13-42). 입력한 아이디 **원문 칸은 없다** — 원문은 DB 에만
   * 있고 1년 뒤 지운다(절대 규칙 9). 계정을 찾았으면 null.
   */
  maskedId: string | null
  ip: string
  tag: LoginTagDto
  /** 브라우저·OS 이름. 성공한 로그인만 있다. */
  device: string | null
  newDevice: boolean
}

/** 요약 카드 넷 — 최근 7일(오늘 포함, 한국 날짜) 안의 시도 수(13-41) */
export type LoginWeekCountsDto = Record<LoginFilterDto, number> & { from: string; to: string }

/**
 * 결과 버튼의 건수 — 남아 있는 기록 전부(screens "필터 버튼" 로그인 이력 줄). `all` 은 "전체"(IP 필터가 걸리면 그 IP 안).
 * `total` 은 IP 필터와 상관없이 남은 기록 전부 — 빈 화면의 두 말을 가른다(리뷰 R-66 다 · R-69)
 */
export type LoginFilterCountsDto = Record<LoginFilterDto, number> & { all: number; total: number }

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

/**
 * 로그 점검 한 줄(03-flows 25, 리뷰 R-177) — 대상 달(지난달, `YYYY-MM`)과 그 달의 점검 기록. 기록이 없으면 `review` 가 null(미완료).
 * 점검자는 이름만(이메일은 싣지 않는다). 메모는 화면에 보이지 않는다 — 변경 이력 · 내보내기에 남는다.
 */
export type LogReviewDto = {
  month: string
  review: { result: 'OK' | 'ISSUE'; reviewedAt: string; reviewer: string } | null
}

// ── 접속 위치 기록(03-flows 30, 03-decisions 13-257 · 리뷰 R-195) ─────────

/** 접속 위치 한 줄의 상태 — 정상 · 미확인 · 알 수 없음 · 확인함 */
/** 원격 접속 기록의 출처(03-flows 30, 리뷰 R-235) */
export type RemoteAccessSourceDto = 'VPN' | 'SECURE_ACCESS'

export type AccessStatusDto = 'OK' | 'UNCONFIRMED' | 'UNKNOWN' | 'REVIEWED'

/**
 * 접속 위치 표 · 구획의 한 줄. 출발지 IP 는 싣지 않는다 — 화면은 지역만 보이고, IP 는 DB 에만 둔다(1년 뒤 지움). 사람 이름 · 자산번호는
 * 이 기록을 볼 수 있는 사람(로그인 이력 조회)에게만 오는 값이다.
 */
export type AccessRowDto = {
  id: string
  /** KST 'YYYY-MM-DD HH:mm' */
  at: string
  person: { id: string; name: string }
  asset: { id: string; assetNo: string } | null
  /** "일본 · 도쿄" — 모르면 null(알 수 없음) */
  region: string | null
  /** 그 일시의 근무지 이름. 없으면 null */
  place: string | null
  /** 원격 접속 기록의 출처(리뷰 R-235) — 기록 탭 "출처" 열에만 글자로 */
  source: RemoteAccessSourceDto
  status: AccessStatusDto
  /** 확인한 줄 — 결과 · 확인일 · 확인자 이름 */
  review: { result: 'APPROVED' | 'ISSUE'; at: string; by: string } | null
}

export type AccessListDto = {
  rows: AccessRowDto[]
  total: number
  /** 켜져 있는가 — 꺼져 있으면 가져오기 · 확인 버튼이 없다 */
  on: boolean
}

/** 가져오기 미리보기(03-flows 30 "가져오기") — 건수 줄 "국내 · 해외 · 미등록 · 오류". 저장하지 않는다 */
export type AccessImportPreviewDto = {
  counts: { domestic: number; abroad: number; unregistered: number; error: number }
  /** 오류 · 미등록 줄 — 행 번호와 까닭만(이메일 · IP 는 싣지 않는다 — 올린 사람의 파일에 이미 있다) */
  problems: { rowNo: number; reason: string }[]
  /** 판정에 쓸 IP 위치 DB 가 있는가. 없으면 모든 줄이 "알 수 없음" 으로 들어간다 */
  geo: boolean
  /** 이름이 다른 열 — 가져오지 않는다. 미리보기가 한 줄로 알린다(screens/integrity "제외되는 열의 안내", 리뷰 R-415) */
  unknown: UnknownColumn[]
  fingerprint: string
}

export type AccessImportApplyDto =
  | { applied: true; added: number; unconfirmed: number }
  | { applied: false; preview: AccessImportPreviewDto }
