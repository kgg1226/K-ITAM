import type { UnknownColumn } from '@/core/domain/csv/header'
import type { PersonSubParts } from '@/core/app/person/same-name'

export type PersonStatus = 'ACTIVE' | 'ON_LEAVE' | 'LEFT'
/** 고용 형태(02-data-model person.employment, 03-flows 39 · 리뷰 R-254) */
export type PersonEmployment = 'EMPLOYEE' | 'EXTERNAL'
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
  /** 이 직무에서 보안 등급을 물려받은 자산 수(screens.md "보안 등급 적용 자산", U-12e). 0 이 아니면 지울 수 없다. */
  inheritedAssets: number
}

export type PersonDto = {
  id: string
  version: number
  /** 이메일. 정보 공개 범위 `person.email` 이 이 사람에게 숨김이면 칸이 없다(07-permissions, 단계 U-4). */
  email?: string
  name: string
  orgId: string | null
  orgName: string | null
  /** 직책(02-data-model person.title, 리뷰 R-54). 공개 범위를 두지 않는다 — 이름 · 조직처럼 늘 온다. 없으면 null */
  title: string | null
  /** 직무. `person.job` 이 숨김이면 id 와 이름이 함께 없다 — 직무로 고르기도 할 수 없다(단계 U-4). */
  jobRoleId?: string | null
  jobRoleName?: string | null
  /** 직무의 보안 등급(조직 구성원 표, U-12e). 직무와 같이 `person.job` 을 따른다 — 점수는 싣지 않는다(03-decisions 7-2). */
  jobGrade?: Grade | null
  status: PersonStatus
  retainUntil: string | null
  /** 고용 형태 · 소속 업체 · 종료 예정일(03-flows 39 · 리뷰 R-254). 공개 범위를 두지 않는다 — 직책과 같이 늘 온다. 업체 · 종료일은 외부 인력만 */
  employment: PersonEmployment
  vendor: string | null
  endsOn: string | null
  /** 외부 인력이고 퇴사 전이며 종료 예정일이 지났나 — 목록의 "외부" 태그를 주황으로. 판단은 service 한 곳 */
  endsPast: boolean
  /**
   * 보유 중인 자산 수. 퇴사 처리를 막는 근거가 된다. 자산 사용자에서 나온 값이라 `asset.holder` 를 따른다 — 숨김이면
   * 칸이 없고, 본인 줄은 늘 온다(05-questions U4-3 · U4-7).
   */
  assetCount?: number
  /** 파기했나 — 이름 · 이메일이 가려진 줄이다(03-flows 18). */
  disposed: boolean
  /** "확인 필요" 이유(03-flows 14-3 · 리뷰 R-300) — 기능 "임직원 자동 반영" 이 켜졌을 때만. 없으면 칸이 없다 */
  syncCheck?: PeopleSyncReason
  /** 자동으로 등록한 날(한국 날짜) — 이름 title "회사 계정 연결 · 처음 등록 yyyy/mm/dd". 기능이 켜졌을 때만 */
  syncCreatedDay?: string
  /** 지금 파기할 수 있나 — 퇴사 · 보유기간이 지남 · 아직 파기하지 않음. 판단은 service 한 곳에서 한다. */
  disposable: boolean
}

/** 최고 관리자 설정 "접속 위치" 의 근무지 목록 한 줄(02-data-model `work_location`) */
export type WorkLocationDto = {
  id: string
  name: string
  /** ISO 3166-1 alpha-2 */
  country: string
  city: string | null
  /** 쓰는 사람이 있어 지우지 않고 숨긴 것 */
  archived: boolean
  people: number
}

export type OrgDto = {
  id: string
  version: number
  parentId: string | null
  name: string
  sortOrder: number
  /**
   * 이 조직과 **하위 조직 전체**의 인원 — 퇴사자만 뺀다(휴직자는 센다). 조직도 숫자와 상세 카드의 "구성원 n명" 이 같은 값이다
   * (03-flows 6 "조직과 분류의 숫자", 03-decisions 13-44).
   */
  peopleCount: number
  /** 조직장(03-decisions 13-43). 이름은 목록 그 자체라 공개 범위로 숨기지 않는다(07-permissions). 없으면 둘 다 null */
  headId: string | null
  headName: string | null
}

/**
 * 조직 구성원 표의 한 줄(screens "조직 관리", U-12e) — 그 조직에 **바로 속한** 사람. 임직원 목록의 줄에 둘을 더한다.
 * `accountCount` 는 활성 계정 수이고 `software.holder` 를 따른다(03-decisions 13-18) — 숨김이면 칸이 없고, 본인 줄은 늘 온다.
 */
export type OrgMemberDto = PersonDto & {
  accountCount?: number
  /** 이 조직의 조직장인가 — 이름 옆 꼬리표 */
  isHead: boolean
  /** 같은 이름의 사람이 둘 이상일 때만 이름 옆 "조직 · 직책"(screens "사람 이름 옆 보조 글", 리뷰 R-57). 파기한 사람에게는 없다 */
  sub?: PersonSubParts
}

export type OrgNodeDto = OrgDto & { children: OrgNodeDto[] }

/** 등급을 바꾸기 전에 보여줄 영향 범위. */
export type GradeImpactDto = {
  jobRoleId: string
  /** ciaSource 가 INHERITED 이고 이 직무를 물려받은 자산 수 */
  affected: number
}

/** CIA 점수 기준 문구의 줄 — 뜻, 3 · 2 · 1점(03-decisions 7-7) */
export type CriteriaRow = 'meaning' | '3' | '2' | '1'
/** CIA 점수 기준 문구 — 기밀성 · 무결성 · 가용성마다 네 줄 */
export type CiaCriteria = Record<'c' | 'i' | 'a', Record<CriteriaRow, string>>

/** 직무 화면 머리의 "보안 등급이란" (단계 U-8) */
export type CriteriaDto = {
  criteria: CiaCriteria
  /** 고친 값인가 — 아니면 기본 문구다 */
  custom: boolean
}

/** 임직원 상세 머리(screens.md "임직원 상세", 단계 U-8). 이메일 · 직무는 정보 공개 범위를 따른다 — 숨김이면 칸이 없다 */
export type PersonDetailDto = {
  id: string
  /** 낙관적 잠금용 — 머리의 "정보 수정" · 상태 바꾸기가 그대로 돌려준다(U-12f). */
  version: number
  name: string
  status: PersonStatus
  /** 조직 링크(조직 화면 `?org=`)와 "정보 수정" 의 기본값(U-12f, U-12k 연결 이동) */
  orgId: string | null
  orgName: string | null
  /** 직책(리뷰 R-54) — 머리의 "조직 · 직책" 과 "정보 수정" 의 기본값. 없으면 null */
  title: string | null
  email?: string
  job?: { id: string; name: string; grade: Grade } | null
  /** 자동으로 등록한 날 — 머리 "자동" 태그(03-flows 14-3 · 리뷰 R-300). 기능이 켜졌을 때만 */
  syncCreatedDay?: string
  /** 지금 보이는 확인 필요 이유 — ⋯ 메뉴 [대상 아님](13-357 ⑦). 기능이 켜졌고 줄이 있을 때만 */
  syncCheck?: PeopleSyncReason
  /** 고용 형태(03-flows 39 · 리뷰 R-254) — 머리 "고용 형태" 칸과 "정보 수정" 의 기본값 */
  employment: PersonEmployment
  vendor: string | null
  /** 종료 예정일과 오늘부터 남은 날(음수면 지남). 외부 인력이고 날짜가 있을 때만 값이 있다 */
  endsOn: string | null
  endsDays: number | null
  disposed: boolean
  /** 지금 파기할 수 있나 — 임직원 목록과 같은 판단(`isDisposable`). ⋯ 의 "파기" 를 보일지 정한다 */
  disposable: boolean
  /**
   * 근무지(03-decisions 13-257 · 리뷰 R-195). 접속 위치 기록이 켜져 있고 로그인 이력 조회 권한이 있을 때만 칸이 있다 — 칸이 없으면 머리 · 정보 수정에
   * 그리지 않는다. null 이면 "근무지 없음"
   */
  workLocation?: { id: string; name: string } | null
  /**
   * 보안 서약 · 교육(03-flows 34, 13-284 · 리뷰 R-238) — `directory` 수정일 때만 칸이 있다. 서약은 서약일이 가장 늦은 줄(없으면 null),
   * 교육은 이수일이 가장 늦은 날(없으면 null)과 올해 이수 여부
   */
  security?: {
    pledge: { id: string; day: string; hasFile: boolean; origin: RecordOriginDto } | null
    trainedOn: string | null
    trainedOrigin: RecordOriginDto | null
    trainedThisYear: boolean
  }
}

/**
 * 임직원 가져오기 미리보기(03-flows 14-1, 리뷰 R-176). 저장하지 않는다 — 적용 때 같은 파일로 다시 판정하고 `fingerprint` 가 다르면
 * 적용하지 않는다. 오류 줄은 행 번호와 이유만 싣는다(이름 · 이메일은 싣지 않는다 — 올린 사람의 파일에 이미 있다).
 */
export type PeopleImportPreviewDto = {
  counts: { created: number; updated: number; unchanged: number; error: number }
  errors: { rowNo: number; reasons: string[] }[]
  /** 이름이 다른 열 — 가져오지 않는다. 미리보기가 한 줄로 알린다(screens/integrity "제외되는 열의 안내", 리뷰 R-415) */
  unknown: UnknownColumn[]
  fingerprint: string
}

/** 적용 결과 — 판정이 미리보기와 달라졌으면 적용하지 않고 새 미리보기를 돌려준다. */
export type PeopleImportApplyDto =
  | { applied: true; counts: PeopleImportPreviewDto['counts'] }
  | { applied: false; preview: PeopleImportPreviewDto }

/** 교육 이수 가져오기 미리보기(03-flows 34, 리뷰 R-238) — 저장하지 않는다. 오류 줄은 행 번호와 이유만(이메일은 싣지 않는다) */
export type TrainingImportPreviewDto = {
  counts: { done: number; unknown: number; error: number }
  errors: { rowNo: number; reasons: string[] }[]
  /** 이름이 다른 열 — 가져오지 않는다. 미리보기가 한 줄로 알린다(screens/integrity "제외되는 열의 안내", 리뷰 R-415) */
  unknown: UnknownColumn[]
  fingerprint: string
}

/** 적용 결과 — 판정이 달라졌으면 새 미리보기. `checked` 는 정기 점검 "교육 이수 확인" 올해 줄을 이번에 완료했는지 */
export type TrainingImportApplyDto =
  | { applied: true; counts: TrainingImportPreviewDto['counts']; checked: boolean }
  | { applied: false; preview: TrainingImportPreviewDto }

/** 서약 · 이수 줄의 출처(03-flows 34 "출처 표시", 13-290 ③) — 화면은 날짜의 title 에만 쓴다 */
export type RecordOriginDto = {
  source: 'MANUAL' | 'IMPORT' | 'SYNC'
  provider: 'XAPI' | 'DOCUSIGN' | null
  /** 기록한 시각(ISO) */
  at: string
  /** 첨부 파일 이름(직접 기록에서 첨부했을 때만) */
  filename: string | null
}

/** 관리자 설정 › 외부 연동 "보안 교육 이수" · "보안 서약" 줄(03-flows 34 "외부 연동 줄", 13-290 ① · ④ · ⑤) */
export type TrainingSyncLineDto =
  | { kind: 'TRAINING' | 'PLEDGE'; state: 'NONE' }
  | { kind: 'TRAINING' | 'PLEDGE'; state: 'NO_RUN'; provider: 'XAPI' | 'DOCUSIGN' }
  | {
    kind: 'TRAINING' | 'PLEDGE'; state: 'OK' | 'FAILING'; provider: 'XAPI' | 'DOCUSIGN'; lastOkAt: string | null
    /** 실패가 이어진 날수 — FAILING 일 때만 의미가 있다. 2일 넘으면 주황 */
    days: number; warn: boolean
    /** 마지막 성공 실행의 원장에 없는 이메일 — 창 표. 이메일은 최고 관리자(이 줄을 보는 사람)에게만 원문(title) */
    unknown: { email: string; masked: string; firstSeenDay: string; count: number }[]
  }

/**
 * 검색형 사람 선택의 후보 한 줄(03-decisions 13-362 · 리뷰 R-280). 이름 · 조직 · 상태만 — 이메일은 후보에 보이지 않는다(⑤).
 * 상태는 대상 범위에 휴직자 · 퇴사자가 들어 있는 칸의 회색 태그용이다(④).
 */
export type PersonPickDto = {
  id: string; name: string; orgName: string | null; status: PersonStatus
  /** 서약 기록 없음 — 서약 보기(`directory` 수정) · 배정(`asset` 수정) 권한이 없으면 항상 false(07-permissions, 리뷰 396) */
  noPledge: boolean
}

/** 후보 목록 — `all` 이면 대상 전원(20명 이하라 입력 전에도 모두 보인다, ⑤) */
export type PersonPickListDto = { rows: PersonPickDto[]; all: boolean }

/** 처음 켤 때의 확인 창(screens 관리자 설정 기능 예외, 03-flows 14-3 · 리뷰 R-300). 이메일은 싣지 않는다 — 목록 다운로드에만 */
export type PeopleSyncPreviewDto =
  | { state: 'NO_CONN' | 'FAILED' }
  | { state: 'OK'; create: number; noOrg: number; names: { name: string; orgName: string | null }[]; more: number }

/** "대상 아님 n개" 창 한 줄 — 최고 관리자에게만 원문 이메일(title) */
/** "대상 아님 n개" 창의 줄 — 지운 사람(이메일 기억) 또는 숨긴 확인 줄(13-357 ⑦). key 는 화면 줄 열쇠 */
export type PeopleSyncExcludedDto = { key: string; email: string; masked: string; name: string; excludedDay: string } & (
  | { kind: 'DELETED' }
  | { kind: 'HIDDEN'; personId: string; reason: PeopleSyncReason }
)

/** 외부 연동 업무 도구 줄 아래 "임직원 수집" 한 줄(screens 외부 연동) */
export type PeopleSyncLineDto = { excluded: PeopleSyncExcludedDto[] } & (
  | { state: 'NO_RUN' }
  | { state: 'OK'; lastOkAt: string; created: number }
  | { state: 'FAILING'; days: number; warn: boolean }
)

/** 임직원 목록 "확인 필요" 이유(03-flows 14-3) — 앞 둘은 저장, "조직 없음" 은 계산 */
export type PeopleSyncReason = 'SUSPENDED' | 'LEFT_ACTIVE' | 'NO_ORG'
