import type { LifeChange, LifeState } from './rules'
import type { PageRange } from '@/core/domain/page-range'
import type { PersonSubParts } from '@/modules/directory/reads'
import type { AttrDefDto } from '@/modules/classification/reads'
import type { EndpointStatusDto } from '@/core/app/endpoint/read'
import type { DomainCheckDto } from '@/core/app/domain-check/read'

export type OpStatus = 'IN_USE' | 'WIPE_REQUIRED' | 'IN_STOCK' | 'REPAIR' | 'DISPOSED'
export type IncidentStatus = 'NONE' | 'SUSPECT_LOST' | 'INVESTIGATING' | 'LOST'
export type IncidentKind = 'LOSS' | 'MALWARE' | 'LEAK' | 'CARRY' | 'OTHER'
export type Grade = 1 | 2 | 3

/** 목록 한 줄. docs/screens.md 의 열 목록을 그대로 따른다. */
export type AssetRowDto = {
  id: string
  assetNo: string
  name: string
  classPath: string
  /** 분류 이름 링크(step-U U-12k) — 분류 경로와 같이 늘 온다 */
  classId: string | null
  /** 사용자 이름 링크(step-U U-12k) — 이름과 같은 판정(`holderOf`)으로 싣는다. 숨김이면 칸이 없다 */
  holderId?: string | null
  /**
   * 사용자 이름. **정보 공개 범위 `asset.holder` 가 숨김이면 칸이 없다**(07-permissions, 단계 U-4) — 없는 것(null)과
   * 숨긴 것(칸 없음)을 가른다. 본인 자산은 늘 온다(05-questions U4-3).
   */
  holderName?: string | null
  /** 공용 자산의 사용 조직 이름(03-flows 6 "공용 배정" · R-273) — 사용자 칸에 "공용 · 조직". 사용자 이름과 같은 판정이라 숨김이면 칸이 없다 */
  sharedOrgName?: string | null
  /**
   * 관리 책임자 열(03-decisions 13-98 · 리뷰 R-53). 이름은 공개 범위 표에 없어 늘 온다 — 자산 상세 머리와 같은 판정(`managerOf`).
   * 맡은 사람이 없으면 null, 이관 대기는 `managerPending`.
   */
  manager: AssetManagerDto | null
  managerPending: { id: string; name: string } | null
  /**
   * 같은 이름의 사람이 둘 이상일 때만 이름 옆 "조직 · 직책"(03-decisions 13-135 · 리뷰 R-54) — 판정은 서버(`sameNameSubs`). 사용자
   * 이름이 가려진 줄에는 없다(절대 규칙 2)
   */
  holderSub?: PersonSubParts
  managerSub?: PersonSubParts
  opStatus: OpStatus
  incidentStatus: IncidentStatus
  /** 사고 종류 — 사고가 없으면 null, 칸이 빈 이전 기록은 분실. 태그가 분실 외 종류를 "사고 · 악성코드" 로 적는다(13-412 · 리뷰 R-366) */
  incidentKind: IncidentKind | null
  auditUnchecked: boolean
  /** 반출 태그(03-flows 29) — "반출 중"(OUT) · "반입 지연"(LATE) · 반출 아님(null) */
  carry: 'OUT' | 'LATE' | null
  /** 태그 "보안 미준수"(13-278 ④) — 연동했고 암호화 안 됨 또는 정책 미준수. 연동 안 한 설치처는 늘 false */
  securityFail: boolean
  /** 태그 "목록에 없음"(13-280 ④) — 클라우드 목록 대조에서 자원 ID 가 목록에 없었다. 연동 안 한 설치처는 늘 false */
  cloudMissing: boolean
  /** 태그 "외부 공개"(03-flows 42 · R-271) — 기능 `public-servers` 가 켜졌고 판정 · 확인이 있을 때만. `wide` 면 주황, `why` 는 title 의 근거 열쇠 */
  publicTag?: PublicTagDto | null
  /** 태그 "약한 설정"(03-flows 26 · 13-320 · R-272)의 title — 기능 `wireless-check` 가 켜졌고 속성이 보이는 무선 AP 가 약한 설정일 때만. 아니면 null */
  weakTitle?: string | null
  /** 태그 "인터넷 통제"(03-flows 26 · 13-322 · R-274) — 기능이 켜졌고 사용자가 보이는 대상 단말일 때만. `title` 은 대상 이유, `issue` 면 주황(가장 최근 확인에서 이상 있음) */
  internetTag?: { title: string; issue: boolean } | null
  /** 대기 중인 외부 공개 후보 IP(둘째 줄 "외부 공개 후보 · IP" + 확인 · 아님). 기능이 꺼졌거나 없으면 빈 목록 */
  publicCandidates?: string[]
  warrantyUntil: string | null
  /** 무상 수리 만료까지 남은 날. 지난 건은 음수. 없으면 null. */
  warrantyDays: number | null
  /**
   * 이 사람이 이 자산에 동작(할당 · 회수 등)을 할 수 있는가 — `asset` 수정 또는 그 자산의 관리 책임자(07-permissions).
   * 자산 목록의 행 선택 체크칸을 이 줄에만 그린다(step-U U-12c). 건마다 동작 api 가 다시 확인한다.
   */
  canAct: boolean
  /** 작업 기록 대상인가(03-flows 45 — 기능 `site-work` · 서버 · 네트워크 분류 · 폐기 아님) — 일괄 작업 줄 "작업 기록" 활성 판정. 아니면 칸이 없다 */
  siteWork?: true
}

/**
 * 폐기 목록의 한 줄(03-flows "폐기 확인과 폐기 목록" · R-35). 열은 월별 내보내기 `폐기 자산.csv` 와 같고 확인서 여부를 더했다.
 * **시리얼은 `asset.serial` 이 이 사람에게 숨김이면 칸이 없다**(07-permissions, 자산 목록과 같다).
 */
export type DisposedRowDto = {
  assetId: string
  /** 폐기 시각(ISO) */
  at: string
  assetNo: string
  name: string
  classPath: string
  serial?: string | null
  model: string | null
  /** 폐기 사유 — R-35 전에 폐기한 자산 · CSV 로 폐기한 자산은 비어 있다 */
  reason: string | null
  actor: string
  /** 그 자산에 첨부(폐기 확인서)가 있는가 */
  certificate: boolean
}

export type DisposedPageDto = { rows: DisposedRowDto[]; total: number; range: PageRange; size: number }

/** 자산 목록 한 쪽(step-U U-12c) — 그 쪽의 줄 · 조건에 맞는 전체 건수 · 쪽 셈(`core/domain/page-range`) */
export type AssetPageDto = {
  rows: AssetRowDto[]
  total: number
  range: PageRange
  /** 실제로 쓴 한 쪽 건수 — 목록에 없는 값을 받았으면 기본 건수(03-decisions 13-13) */
  size: number
}

export type AssetEventDto = {
  id: string
  type: string
  at: string
  /** 수행자 표시 — "이름 (이메일)" · "알 수 없음 (앞 8자)" · "시스템"(screens.md "수행자 표시"). 계정 id 는 보내지 않는다. */
  actor: string
  /** 수행자 계정에 이어진 사람 — 이름이 임직원 상세로 가는 링크(03-decisions 13-51). 없으면 칸이 없다 */
  actorPersonId?: string
  /** 수행자의 "조직 · 직책" — 이어진 임직원이 같은 이름일 때만(screens "사람 이름 옆 보조 글", 리뷰 R-57) */
  actorSub?: PersonSubParts
  source: string
  /** 관리 책임자 자격으로 한 일인가 — `after.byManager`(03-flows 21 "기록", 단계 U-5b). 화면이 "관리 책임자" 꼬리표를 붙인다 */
  byManager: boolean
  /** 어느 화면에서 했나 — `after.path`. 없으면 null */
  path: string | null
  /** 분실 외 사고의 신고 · 확정 · 종결이면 그 종류(13-412 · 리뷰 R-366) — 이력 줄 "사고 신고 · 악성코드". 분실이면 칸이 없다 */
  incidentKind?: IncidentKind
  /** 대여 연장(`LOAN_EXTEND`, 03-flows 28) — 이력 줄 "대여 연장 · 앞 날짜 → 새 날짜 · 사유" */
  loanExtend?: { from: string | null; to: string | null; reason: string | null }
  /** 반입 연장(`CARRY_EXTEND`, 03-flows 29) — 대여 연장과 같은 꼴 */
  carryExtend?: { from: string | null; to: string | null; reason: string | null }
  /** 반출(`CARRY_OUT`) — 이력 줄 "반출 · 수리 맡김 · 승인 이름 · 반입 예정 날짜". 사유는 코드, 화면이 말로 바꾼다 */
  carryOut?: { reason: string | null; memo: string | null; approver: string | null; dueAt: string | null }
  /** 반입(`CARRY_IN`) — 반입일 */
  carryIn?: { inAt: string | null }
  /** 작업 기록(`SITE_WORK`, 03-flows 45) — 이력 줄 "작업 기록 · 부품 교체 · 외부 업체 · 승인 이름". 업체 · 작업자 이름 · 내용은 줄의 title */
  siteWork?: { kind: string; worker: 'PERSON' | 'VENDOR'; approver: string | null; title: string }
  /** 보안 상태 수집(`ENDPOINT_SYNC`, 03-flows 6) — OS 이전 → 새 · 암호화 이전 → 새. 바뀐 쪽만 */
  endpointSync?: { os: { from: string; to: string } | null; enc: { from: boolean | null; to: boolean | null } | null }
  /** OS 상세 버전 이전 → 새(13-444 · R-414) — 직접 수정 · CSV · 수집. 값이 없으면 "—" */
  osDetail?: { from: string; to: string }
}

/**
 * 자산의 관리 책임자(02-data-model `asset.managerId`). 공개 범위 표에 없어 늘 보인다. `sub` 는 자산 상세 머리만 싣는다 — 같은 이름의
 * 사람이 둘 이상일 때만 "(조직)" 자리의 "조직 · 직책"(리뷰 R-57). 목록 열은 줄의 `managerSub` 를 쓴다(R-54)
 */
export type AssetManagerDto = { id: string; name: string; orgName: string | null; left: boolean; sub?: PersonSubParts }


/**
 * 자산 상세 "라이프사이클" 띠의 재료(03-decisions 13-252 · 리뷰 R-190). 사람은 id 대신 이 자산 안에서만 쓰는 열쇠(`h1` …)이고,
 * `names` 에는 이 사람에게 보이는 사용자 이름만 있다(07-permissions `asset.holder`)
 */
export type AssetLifeDto = {
  /** 등록일(KST) — 취득일이 없을 때 축의 왼쪽 끝 */
  registeredOn: string
  /** 분류의 내용연수(물려받은 값까지) — 없으면 null */
  usefulLifeYears: number | null
  current: LifeState
  changes: LifeChange[]
  names: Record<string, string>
}

export type AssetDetailDto = {
  id: string
  version: number
  assetNo: string
  /** 일련번호. `asset.serial` 이 숨김이면 칸이 없다(단계 U-4). */
  serial?: string | null
  name: string
  classId: string | null
  classPath: string
  /** 분류별 속성 값. `asset.attrs` 가 숨김이면 칸이 없다(단계 U-4). */
  attrs?: Record<string, unknown>
  /** 위치로 묶이지 않은 옛 설치 위치 글(13-316 ③ 보완, 리뷰 R-268) — 설치 위치 값이 비었고 속성이 보일 때만. 상세 칸 title */
  installLocationLegacy?: string
  /** 보호설비 점검 기한을 넘긴 날수(03-flows 26 · 13-317 · 리뷰 R-269) — 기능 `protective-equipment` 가 켜졌고 속성이 보이며 다음 점검일을 넘었을 때만. 상세 마지막 점검일 옆 주황 태그 */
  inspectOverdueDays?: number
  /** 무선 AP 약한 설정(03-flows 26 · 13-320 · R-272) — 머리 태그 title 과 주황 글자로 그릴 속성 열쇠. 기능이 켜졌고 약한 설정일 때만 */
  weakTitle?: string
  weakKeys?: string[]
  /** 인터넷 접속 통제 대상 단말(03-flows 26 · R-274) — 목록 행과 같은 판정 */
  internetTag?: { title: string; issue: boolean }
  /** 상속이 적용된 입력칸 정의. 상세와 수정 화면이 같은 목록을 쓴다. */
  attrDefs: AttrDefDto[]
  opStatus: OpStatus
  incidentStatus: IncidentStatus
  /** 사고 종류 — 머리 태그가 분실 외 종류면 "사고 · 악성코드"(13-286 ②, 리뷰 R-240). 사고 상태가 NONE 이면 null */
  incidentKind: IncidentKind | null
  auditUnchecked: boolean
  /** 회수한 뒤 수리 중(13-435 · 리뷰 R-394) — [수리 완료]의 선택 칸이 "초기화 필요" 하나만 보이고 `title` "회수한 기기" */
  repairAfterReturn: boolean
  /** `asset.holder` 가 숨김이면 id 와 이름을 **함께** 뺀다 — id 를 임직원 목록과 맞대 알아내지 못하게(U4-3). 본인 자산은 늘 온다. */
  holderId?: string | null
  holderName?: string | null
  /** 공용 자산의 사용 조직(03-flows 6 "공용 배정" · R-273) — 사용자 카드에 큰 글씨 "공용" 과 그 아래 조직. 사용자와 같은 판정이라 숨김이면 칸이 없다 */
  sharedOrgName?: string | null
  /** 사용자의 "조직 · 직책" — 같은 이름의 사람이 둘 이상일 때만(리뷰 R-57). 사용자 이름이 가려지면 없다(절대 규칙 2) */
  holderSub?: PersonSubParts
  cia: { c: Grade; i: Grade; a: Grade }
  ciaSource: 'INHERITED' | 'MANUAL'
  /**
   * 등급을 물려준 직무(리뷰 R-33). `INHERITED` 이고 물려준 직무가 있을 때만 있다 — 없으면 재고 기본 등급이다.
   * `jobName` 은 사용자의 `person.job` 이 숨김이면 null(directory 가 거른 값).
   */
  ciaFrom: { jobName: string | null } | null
  warrantyUntil: string | null
  eolUntil: string | null
  /** 교체 안 함(리뷰 R-99) — 재무 교체 예상가에서만 뺀다 */
  noReplace: boolean
  model: string | null
  osProduct: string | null
  osRelease: string | null
  osEdition: string | null
  /** OS 상세 버전과 기록일(YYYY-MM-DD, 13-444 · R-414). 함께 있거나 함께 비어 있다 */
  osDetail: string | null
  osDetailAt: string | null
  /** "자동" 태그 — 값이 마지막으로 수집한 값과 같을 때 마지막 수집의 한국 날짜. 아니면 null */
  osDetailAuto: string | null
  /** 다음에 누를 수 있는 동작만 담는다. 화면이 전이표를 다시 알 필요가 없다. */
  allowed: ('ASSIGN' | 'RETURN' | 'WIPE_DONE' | 'REPAIR_IN' | 'REPAIR_OUT' | 'DISPOSE')[]
  /** 관리 책임자 · 이관 대기(03-flows 21). 맡은 사람이 없으면 null */
  manager: AssetManagerDto | null
  /** `id` 는 수정 칸의 고르기에서 지금 대기 중인 사람을 빼는 데 쓴다(리뷰 R-53). `sub` 는 같은 이름일 때만(리뷰 R-57) */
  managerPending: { id: string; name: string; sub?: PersonSubParts } | null
  /**
   * 서버가 판정한 것 — 화면이 판정을 다시 하지 않는다. `write` 는 `asset` 수정 또는 그 자산의 관리 책임자(수정 · 할당 · 회수 ·
   * 초기화 완료 · 첨부 올리기), 나머지는 관리 책임자 지정 · 이관 확인(03-decisions 8-3).
   */
  can: { write: boolean; assignManager: boolean; acceptManager: boolean }
  events: AssetEventDto[]
  /**
   * 보조저장매체 대여(03-flows 28, 03-decisions 13-255, 리뷰 R-193) — 사용 중이고 반납 예정일이 있을 때만. 연장 횟수는 지금 배정 뒤의
   * `LOAN_EXTEND` 수. 승인자 · 사유는 싣지 않는다(화면 메타 줄에 없음 — 배정 이력에 남는다)
   */
  loan: { dueAt: string; extendCount: number } | null
  /** 보조저장매체 표시 분류(물려받은 것까지)인가 — 배정 칸에 승인자 · 사유 · 반납 예정일을 그린다 */
  removable: boolean
  /**
   * 지금 반출(03-flows 29, 03-decisions 13-256, 리뷰 R-194) — 반출 중일 때만. tag 는 "반출 중"(OUT) · 반입 예정일이 지나면 "반입 지연"(LATE).
   * 사유 · 승인자는 싣지 않는다(메타 줄에 없음 — 반출 이력 줄에 남는다)
   */
  carry: { outAt: string; dueAt: string; tag: 'OUT' | 'LATE'; extendCount: number } | null
  /** PC 보안 상태(13-278 · R-231) — 연동했고 수집 기록이 있을 때만. 없으면 null(줄을 그리지 않는다) */
  security: EndpointStatusDto | null
  /** 상세 머리 태그 "목록에 없음"(13-280 ④) */
  cloudMissing: boolean
  /** 도메인 · 인증서 자동 확인(03-flows 33 · R-237) — 대상 분류가 아니면 null */
  domainCheck: DomainCheckDto | null
  /** 핵심 자산 복구 계획(03-flows 40 · 리뷰 R-256) — 기능 `recovery-plan` 이 켜졌고 핵심 자산(가용성 3 · 폐기 아님)일 때만. 아니면 null(구획 없음) */
  recovery: RecoveryDto | null
  /** 외부 공개 근거 줄 · 머리 태그(03-flows 42 · R-271) — 기능 `public-servers` 가 켜졌고 판정 줄(공인 IP 만 포함) · 확인이 있을 때만. 아니면 null */
  publicMark?: PublicMarkDto | null
  /** ⋯ "작업 기록" 을 보일까(03-flows 45) — 기능 `site-work` · 서버 · 네트워크 자산 · 고칠 수 있는 사람 */
  siteWork: boolean
}

/** 목록 · 상세 태그 "외부 공개" */
export type PublicTagDto = { wide: boolean; why: 'EC2' | 'LB' | 'RDS' | 'CONFIRMED' }

/** 상세 근거 줄 — `exposed` 가 거짓이면 "공인 IP" 줄. `at` 은 ISO(판정 · 확인 시각) */
export type PublicMarkDto = PublicTagDto & { exposed: boolean; address: string | null; ports: string[]; at: string }

/** 복구 테스트 기록 한 줄 — 고치거나 지우지 않는다 */
export type RecoveryTestDto = { testedOn: string; minutes: number; took: string; over: boolean; note: string | null }

/** 자산 상세 "복구 계획" 구획(screens "자산 상세" 2026-12-23) */
export type RecoveryDto = {
  /** 낡은 판 거절용 — 계획이 없으면 null */
  version: number | null
  rto: 'H4' | 'D1' | 'D3' | 'W1' | null
  rpo: 'H1' | 'D1' | 'W1' | 'NONE' | null
  /** "4시간 · 데이터 1일" — 목표 시간이 비면 null */
  goal: string | null
  alternative: string | null
  /** 따로 정한 복구 담당 — 비면 관리 책임자를 보인다 */
  ownerId: string | null
  /** 보이는 복구 담당(따로 정한 사람 또는 관리 책임자). left = 퇴사 → 주황 "재지정 필요" */
  owner: { name: string; left: boolean } | null
  /** 절차 문서 — 이 자산의 첨부. at = 올린 날(다운로드 링크 글자) */
  doc: { id: string; at: string } | null
  /** 테스트일이 가장 늦은 테스트 · stale = 365일 넘음 */
  last: (RecoveryTestDto & { stale: boolean }) | null
  /**
   * 마지막 백업(리뷰 R-291) — 클라우드 자원 대조로 자원 ID 가 맞은 자산이고 연동 · 백업 조회 권한이 있을 때만. 그 밖은 null(줄 없음).
   * `at` 이 null 이면 백업 기록 없음(회색 "없음"). `fetchedAt` 은 출처 title
   */
  backup: { at: string | null; fetchedAt: string; over: boolean } | null
  /** 모든 테스트 — 테스트일 늦은 것이 위 */
  tests: RecoveryTestDto[]
  /** 절차 문서로 고를 수 있는 첨부(수정할 수 있을 때만) */
  docChoices: { id: string; filename: string }[]
  /** 수정 · 테스트 기록 — 자산 수정과 같은 판정 */
  can: boolean
}

/** 대시보드의 자산 상태 막대 — 오늘 할 일 카드는 각 모듈의 조각이다(단계 U-7) */
export type DashboardDto = {
  total: number
  byStatus: { status: OpStatus; count: number }[]
}

/**
 * 대시보드 카드 줄의 "하드웨어 자산"(03-decisions 13-102) — 보유(폐기 제외) 대수와 대분류별 대수 앞 셋 · 나머지 합.
 * 분류가 없는 자산은 "분류 없음" 한 묶음이다.
 */
export type HardwareCountDto = {
  total: number
  top: { name: string; count: number }[]
  rest: number
}

/** 첨부 한 줄(03-flows 16). 열쇠·올린 사람 id 는 내려보내지 않는다. */
export type AttachmentDto = {
  id: string
  filename: string
  size: number
  at: string
}

/** 임직원 상세의 보유 자산 한 줄(screens.md "임직원 상세", 단계 U-8) — 자산번호 · 이름 · 할당일 */
/**
 * 임직원 상세 "보유 자산" 한 줄(screens/directory "임직원 상세", 03-decisions 13-394 ① · 리뷰 R-339). `opStatus` 는 줄 끝 상태 태그를 고르려고 싣는다.
 * `returnable` 은 사용 중이고 보는 사람이 그 자산을 수정할 수 있을 때만 있다 — 줄 끝 [회수 접수] 를 그린다(api 가 같은 판정을 다시 한다).
 */
export type PersonAssetDto = {
  id: string
  assetNo: string
  name: string
  assignedOn: string | null
  opStatus: 'IN_USE' | 'WIPE_REQUIRED' | 'REPAIR' | 'IN_STOCK'
  returnable?: true
  /**
   * 본인 상세에서 [회수 접수] 가 없는 줄의 동작 링크(13-408 · 리뷰 R-361) — 위 층 모듈이 등록한 동작의 이름과 주소(언어 없는 경로)만.
   * 현재는 "사고 신고" 하나이고, 이미 신고한 자산 · 남의 자산에는 없다
   */
  act?: { label: string; href: string }
}

/** 임직원 상세 "보유 자산" 조각 — 표 줄과 [자산 할당] 구획을 그릴지(퇴사 전이고 할당할 수 있는 권한 · 자산이 있을 때, 13-394 ①) */
export type PersonAssetsDto = { rows: PersonAssetDto[]; canAssign: boolean }

/** [자산 할당] 후보 한 줄(13-394 ① · 리뷰 R-339) — id · 자산번호 · 이름 · 분류 이름만 */
export type AssignableAssetDto = { id: string; assetNo: string; name: string; className: string | null }

/** [자산 할당] 후보 목록 — 자산번호 순 최대 20줄과 조건에 맞는 전체 건수 */
export type AssignableAssetListDto = { rows: AssignableAssetDto[]; total: number }

/**
 * 퇴사 정리 상자의 "회수할 자산" 한 줄(03-decisions 13-161 · 리뷰 R-68) — 그리는 칸만. `send` 는 "회수 접수" 가 보낼 동작이고,
 * 그 자산을 회수할 권한(`asset` 수정 또는 그 자산의 관리 책임자)이 없으면 없다 — 단추 없이 줄만 그린다.
 */
export type LeaveAssetDto = {
  id: string
  assetNo: string
  name: string
  opStatus: 'IN_USE' | 'REPAIR'
  send?: { action: 'RETURN' } | { action: 'REPAIR_OUT'; repairTo: 'WIPE_REQUIRED' }
  /** 분실로 확정한 자산 — 퇴사를 막지 않아 "회수할 자산" 건수에서 빠지고 동작 없이 "분실" 태그로 보인다(13-461 · 리뷰 R-428) */
  lost?: true
}

/**
 * 분류 상세의 "이 분류의 자산"(조각 `class.detail`, screens "분류", 03-decisions 13-45). 그 분류와 하위 분류에 붙은 자산 가운데
 * 폐기를 뺀 **최근 등록 10건**. 사용자 이름은 자산 목록과 같은 공개 범위다(`holderName` 이 없으면 숨김).
 */
export type ClassAssetsDto = {
  rows: Pick<AssetRowDto, 'id' | 'assetNo' | 'name' | 'holderName' | 'opStatus'>[]
  /** 폐기를 뺀 전체 수 — 트리의 숫자와 같다 */
  total: number
  /** "자산 목록에서 보기" 가 넘길 말단 분류 id */
  leafIds: string[]
}

/** 위치별 대수(03-flows 26 "설치 위치 목록", 리뷰 R-268) — 폐기 제외, 이름 순. `protectedZone` 이 null 이면 "확인 필요" */
export type InstallLocationCounts = {
  locations: { id: string; name: string; protectedZone: boolean | null; count: number }[]
  unassigned: number
}

/** 설정 "설치 위치" 목록 */
export type InstallLocationListDto = {
  rows: { id: string; version: number; name: string; protectedZone: boolean | null; count: number }[]
  unassigned: number
  canManage: boolean
}
