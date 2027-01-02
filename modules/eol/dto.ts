import type { PersonSubParts } from '@/modules/directory/reads'
import type { OsEdition } from '@/core/domain/os-name'
import type { UpgradeReason, VerdictSource } from './rules'

/** 화면과 알림이 보는 한 줄. 서버가 보내는 값은 여기 적은 칸만 포함한다(절대 규칙 2). */
export type EolRowDto = {
  assetId: string
  assetNo: string
  name: string
  /** 사용자 이름. `asset.holder` 가 이 사람에게 숨김이면 칸이 없다(단계 U-4). */
  holderName?: string | null
  /** 사용자 이름 링크(step-U U-12k) — 이름과 같은 판정으로, 숨김이면 칸이 없다 */
  holderId?: string | null
  /** 사용자의 "조직 · 직책" — 같은 이름의 사람이 둘 이상일 때만(리뷰 R-57). 이름이 숨김이면 없다 */
  holderSub?: PersonSubParts
  /** 화면에 앞세우는 값. `Windows 11 24H2` 처럼 릴리스가 주 표시다(screens/eol "OS 표기"). 해석할 수 없으면 입력한 값 그대로 */
  osLabel: string
  /** 이름 아래 보조 글자의 에디션(수집한 값). 그 릴리스에 에디션 구분이 없거나 미확인이면 null */
  osEditionKind: OsEdition | null
  /** macOS 의 별칭("Sonoma") — title 로만 쓴다. 없으면 null */
  osAlias: string | null
  osProduct: string
  osRelease: string
  osEdition: string
  /** 'YYYY-MM-DD'. 보안 지원 종료일. 미수집 · 미발표면 null. */
  eolDate: string | null
  /** 지난 날. 음수면 아직 남았다. */
  daysPast: number | null
  verdict: 'NONE' | 'UPGRADE' | 'REPLACE' | 'HOLD'
  /** 에디션이 비어 가장 이른 종료일을 쓴 경우. 화면에 "에디션 미확인" 을 띄운다. */
  editionGuessed: boolean
  /** 그 릴리스가 `os_eol` 에 없는 경우. "종료일 미수집" 을 띄운다. */
  notCollected: boolean
  model: string | null
  /** `hw_support` 에 적힌 상위 OS 의 화면 표기("Windows 11 24H2"). 없으면 null — 판정이 보류된다. */
  maxOs: string | null
  /** 벤더 문서. 교체 판정을 확인할 때 누른다. */
  policyLink: string | null
  /** 현재 OS 에 대한 확인 기록이 있으면 그 시각. OS 가 바뀌면 null 로 돌아간다. */
  confirmedAt: string | null
  /** 확인 기록은 있으나 그때의 OS 와 지금이 다른 경우. "재확인 필요" 를 띄운다. */
  needsRecheck: boolean
  /** OS 는 같은데 판정이 확인 때와 달라져 다시 확인할 때만 true(13-366 ⑤) — "재확인 필요" 의 title 이 다르다 */
  recheckVerdict?: true
  /** 판정 출처(13-366 ③) — Intune 연동일 때만 값이 있다. 보류는 null */
  source: VerdictSource
  /** 기기 값을 받은 날 'YYYY-MM-DD' — `source` 가 `DEVICE` 일 때만 */
  sourceDay: string | null
  /** 기기 값 "기기 교체" 의 불가 이유 — 그 밖의 줄은 빈 목록 */
  reasons: UpgradeReason[]
}

export type EolSummaryDto = {
  /** 수집일. 가장 최근 `fetchedAt`. 비어 있으면 null. */
  fetchedOn: string | null
  upgrade: number
  replace: number
  hold: number
  /**
   * 그 OS 릴리스가 `os_eol` 에 없어 **판정 자체를 못 한** 자산 수.
   * 목록에는 오르지 않는다(조치가 필요한지 알 수 없다) — 그래서 숫자로 알린다.
   * 0 이 아니면 수집 범위 밖 OS 가 쓰이고 있다는 뜻이다.
   */
  notCollected: number
  /** OS 가 있고 상세 버전이 없는 자산 수(13-444 · R-414) — 0 이면 줄을 그리지 않는다. 자산 목록 `?osDetail=none` 과 같은 조건 */
  osDetailNone: number
  /** 상한에 닿았는지. rows 보다 크면 화면이 그 사실을 적는다(07-pitfalls 16). */
  total: number
  shown: number
}

export type HwSupportDto = {
  id: string
  model: string
  maxOs: string
  updatedAt: string
}

/**
 * 자산 상세 "끝나는 날" 의 보안 지원 종료 줄(03-decisions 13-97 · 리뷰 R-52). 판정은 목록과 같다 — 에디션이 비면 그 릴리스의
 * 가장 이른 종료일(`pickEol`).
 */
export type AssetEosDto = {
  /**
   * `NO_OS` OS 제품 · 릴리스 가운데 하나라도 비었다 · `NOT_COLLECTED` 그 릴리스의 종료일을 모으기 전 · `UNANNOUNCED` 수집했으나
   * 종료일이 발표되지 않았다(지원 중, 리뷰 R-373) · `FOUND` 종료일이 있다
   */
  state: 'NO_OS' | 'NOT_COLLECTED' | 'UNANNOUNCED' | 'FOUND'
  /** 'YYYY-MM-DD'. `FOUND` 일 때만 */
  eolDate: string | null
  /** 에디션이 비어 가장 이른 종료일을 쓴 경우 — 화면이 "에디션 미확인" 을 붙인다 */
  editionGuessed: boolean
}
