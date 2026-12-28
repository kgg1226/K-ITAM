// 보안 사고 화면이 주고받는 값. 시각은 한국 시각 문자열.
import type { PersonSubParts } from '@/modules/directory/reads'
import type { IncidentKind } from '@/core/domain/asset/types'

export type IncidentRowDto = {
  assetId: string
  assetNo: string
  name: string
  holderName: string | null
  /** 사용자 이름 링크(step-U U-12k) — lifecycle 이 이름과 같은 판정으로 낼 때만 */
  holderId?: string | null
  /** 사용자의 "조직 · 직책" — 판정을 기다리는 표에서, 이름이 보이고 같은 이름의 사람이 둘 이상일 때만(리뷰 R-57) */
  holderSub?: PersonSubParts
  incidentStatus: 'SUSPECT_LOST' | 'INVESTIGATING' | 'LOST'
  /** 사고 종류(03-flows 8, 리뷰 R-240) */
  kind: IncidentKind
  auditUnchecked: boolean
  /** 기밀성 등급 3 이면 체크리스트의 개인정보·기밀 확인을 먼저 한다. */
  highConfidentiality: boolean
  /** 판정에 함께 보내 그 사이 바뀐 자산을 판정하지 않게 한다. */
  version: number
  /** 이 상태가 된 이유 — 신고 사유나 실사 승격. */
  reportedAt: string | null
  reportNote: string | null
}

export type IncidentEventRowDto = {
  id: string
  at: string
  assetId: string
  assetNo: string
  type: 'LOST_REPORT' | 'AUDIT_ESCALATE' | 'LOST_CONFIRM' | 'LOST_DISMISS'
  /** 그 사고의 종류 — 칸이 없던 때의 기록은 분실 */
  kind: IncidentKind
  note: string | null
  actor: string | null
  /** 수행자의 "조직 · 직책" — 이어진 임직원이 같은 이름일 때만(리뷰 R-57) */
  actorSub?: PersonSubParts
}

export type ReportTargetDto = {
  assetId: string
  assetNo: string
  name: string
  holderName: string | null
  /** 사용자 이름 링크 — 이름과 같은 판정으로 */
  holderId?: string | null
}

/** 탭 머리 아래 값 줄 — 올해 종류별 신고 건수, 0 인 종류는 빠져 있다(screens "보안 사고") */
export type IncidentYearDto = {
  year: string
  counts: { kind: IncidentKind; n: number }[]
}

// ── 사고 대응 모의훈련(03-flows 8 "훈련 신고의 자리와 규칙", 03-decisions 13-343 · 리뷰 R-289) ──

/** 판정 대기 표의 훈련 행. 자산은 고른 신고만, 이 사람이 볼 수 있는 칸만(자산번호 · 이름) */
export type DrillRowDto = {
  id: string
  kind: IncidentKind
  version: number
  reportNote: string
  /** 신고 시각(ISO) */
  reportedAt: string
  asset: { id: string; assetNo: string; name: string } | null
  /** 확인 항목 수(m) */
  checksTotal: number
}

/** 훈련 신고의 자산 후보 — 검색형 칸(core/ui/person-pick)이 받는 모양. `code` 는 자산번호, `orgName` 은 대분류 · 사용자 */
export type DrillAssetChoiceDto = { id: string; name: string; code: string; orgName: string | null; status: 'ACTIVE' }

// ── 보안 위반 조치(03-flows 46, 03-decisions 13-325 · 리뷰 R-277) ──

/** 줄의 대상 — 자산이면 자산번호 · 사용자(공개 범위대로), 사람이면 이름 · 조직 · 지금 사유 */
export type ViolationTargetDto =
  | { type: 'asset'; assetId: string; assetNo: string; holderName: string | null; holderId?: string | null }
  | { type: 'person'; personId: string; name: string; org: string | null; reasons: ('pledge' | 'training')[] }

export type ViolationRowDto = {
  id: string
  kind: 'ENDPOINT' | 'CARRY_OVERDUE' | 'LOAN_OVERDUE' | 'PLEDGE_TRAINING'
  target: ViolationTargetDto
  /** 탐지일(한국 날짜) */
  detectedOn: string
  /** 탐지일부터 오늘까지 날 수 */
  days: number
  action: 'NOTICE' | 'EXPLAINED' | 'HR_NOTIFIED' | 'NOT_APPLICABLE' | null
  actionOn: string | null
  memo: string | null
  /** 최근 처리 줄만 — 해소(수집 작업이 본 날) 또는 해당 없음(조치일) */
  closed: { how: 'RESOLVED' | 'NOT_APPLICABLE'; on: string } | null
}

export type ViolationsDto = {
  /** 조치 필요 기준 일수(설치처 설정값) */
  days: number
  today: string
  open: ViolationRowDto[]
  recent: ViolationRowDto[]
  /** 조치 기록 버튼 — `loss` 수정 */
  canAct: boolean
}
