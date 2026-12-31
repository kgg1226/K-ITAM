// 자산 지도 모듈이 주고받는 값. 지금은 대시보드 "최근 변경" 하나다(단계 U-7b, 04-architecture).
import type { PersonSubParts } from '@/modules/directory/reads'
import type { CloudMapData, Unplaced } from '@/core/domain/cloud/map'
import type { DrawAsset, Drawing } from './drawing'

/** 대시보드 "최근 변경" 한 줄 — 수행자를 보이지 않으므로 계정 id 도 사람 id 도 보내지 않는다(03-decisions 13-51 — 링크할 수행자 이름이 없다) */
export type RecentChangeDto = {
  id: string
  kind: 'ASSIGN' | 'RETURN' | 'LOST_REPORT' | 'SEAT_ASSIGN' | 'SEAT_RELEASE'
  target: string
  /** 누르면 갈 곳(언어 경로 없이) — 자산 상세 · 소프트웨어 상세 */
  href: string | null
  /** 사용자 이름 — 숨김이면 없음, 사람이 없으면 null */
  user?: string | null
  /** 사용자의 "조직 · 직책" — 이름이 하나 보이는 줄에서 같은 이름의 사람이 둘 이상일 때만(리뷰 R-57). 묶은 줄("n명")에는 없다 */
  userSub?: PersonSubParts
  /** 분실 외 사고 신고의 종류 이름(예 "악성코드") — 줄은 "사고 신고", 이 이름은 태그의 title(13-412 · 리뷰 R-366). 분실이면 없다 */
  incident?: string
  /** 묶은 할당의 사람 수. 1 이면 묶지 않은 줄 */
  count: number
  /** "10분 전" · "어제" */
  when: string
}

/** 네트워크 구성도 판 한 줄(screens "네트워크 구성도") — 올린 사람은 계정 이름만, 계정 id 는 보내지 않는다 */
export type NetworkMapVersionDto = {
  id: string
  version: number
  /** 한국 날짜 `YYYY-MM-DD` */
  day: string
  uploader: string
  note: string
  filename: string
  kind: 'png' | 'pdf' | 'drawio'
  size: number
  /** 화면에서 그린 버전 — [수정] 으로 이어 그릴 수 있다(03-flows 48) */
  drawn: boolean
}

/** 네트워크 구성도 화면 — 최신이 위. 첫 줄이 현재 판이다 */
export type NetworkMapDto = {
  versions: NetworkMapVersionDto[]
  /** 현재 버전의 그림에 연결된 자산 중 폐기된 수. 직접 그린 버전이 아니면 0 */
  disposed: number
}

/** 구성도 그리기 화면(03-flows 48) — 최고 관리자만. 자산은 번호 · 이름 · 폐기 여부만 */
export type NetworkDrawDto = {
  /** 이어 그리는 버전 번호. 새로 그리면 null */
  from: number | null
  drawing: Drawing
  assets: DrawAsset[]
  /** 후보가 상한을 넘었는지 — 그러면 화면이 검색을 서버에서 한다(리뷰 R-328) */
  more: boolean
}

/**
 * 네트워크 구성도 클라우드 탭(screens "클라우드 탭", 03-flows 43 · 리뷰 R-294). 최고 관리자만 받는다 — 사설 IP · 대역 · 보안 그룹 규칙은
 * 파일 판의 구성도와 같은 정보다. 원장 연결은 그림에 있는 자원만, 자산 id 하나씩(자산 상세 링크).
 */
export type CloudMapViewDto = {
  /** 마지막 성공 수집 시각(ISO) — 없으면 null("아직 수집하지 않았습니다") */
  collectedAt: string | null
  map: CloudMapData | null
  unplaced: Unplaced[]
  /** 마지막 실행이 실패면 그 시각(ISO) · 까닭 코드. `AUTH` 면 그림 대신 "권한 없음" */
  failed: { at: string; reason: string } | null
  /** 자원 ID → 자산 id */
  ledger: [string, string][]
  /** 외부 공개 판정이 외부 공개로 본 자원 ID(기능 "외부 공개 서버" 가 꺼져 있으면 비움) */
  exposed: string[]
}
