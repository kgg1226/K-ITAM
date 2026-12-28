/**
 * 외부 연동 상태 판정 한 틀(03-decisions 13-383 ⑤ · 리뷰 R-314, 조사 `integrations-survey.md` 9-2). 연결마다 읽기 함수 하나가
 * 이 꼴의 값을 돌려주고(`Slot.integrations`), 설정 화면과 대시보드 오늘 할 일의 외부 연동 오류 표시가 같은 값을 읽는다.
 * 주황 기준은 여기 상수 하나다 — 연결마다 두던 `*_FAIL_WARN_DAYS` 는 이 상수를 다시 내보낸다.
 * 도메인 자동 확인(`DOMAIN_FAIL_WARN_DAYS` 7일)은 자산 단위 확인이라 대상이 아니다.
 */

/** "실패가 2일을 넘으면 주황"(13-278 · 13-376 ⑤ · 13-383 ④) */
export const INTEGRATION_FAIL_WARN_DAYS = 2

/** 실패가 이어진 날 수가 주황 기준을 넘었나 */
export const integrationWarn = (failDays: number): boolean => failDays > INTEGRATION_FAIL_WARN_DAYS

/**
 * 상태값 여섯 — 메신저(`MessengerState`)와 업데이트 확인이 이미 쓰는 값을 모은 것.
 * 끔(연동하지 않음) · 값 없음(켰지만 연결 값이 비었음) · 기록 없음(아직 한 번도 돌지 않음) · 연결됨 · 실패 중 · 권한 없음
 */
export const INTEGRATION_STATES = ['OFF', 'NOT_SET', 'NO_HISTORY', 'CONNECTED', 'FAILING', 'DENIED'] as const
export type IntegrationState = (typeof INTEGRATION_STATES)[number]

/** 연결 하나의 상태. `failDays` 는 FAILING 일 때 실패가 이어진 날 수, 그 밖에는 0 */
export type IntegrationStatus = {
  key: string
  state: IntegrationState
  /** 마지막 성공 시각(ISO). 없으면 null */
  lastOkAt: string | null
  failDays: number
}

/** 대시보드 외부 연동 오류 표시에 오를 것인가 — 실패 중이고 주황 기준을 넘었을 때만 */
export const integrationFailing = (s: IntegrationStatus): boolean => s.state === 'FAILING' && integrationWarn(s.failDays)

/**
 * 외부 연동 오류 표시의 이름 순서(13-383 ④) — 실패가 오래된 것(날 수가 큰 것)이 앞. 날 수가 같으면 받은 순서(등록 순서)를 지킨다.
 * 이름은 부르는 쪽이 준다(core/domain 은 화면 글을 모른다)
 */
export function failingNames<T extends { name: string; status: IntegrationStatus }>(list: readonly T[]): string[] {
  return list
    .map((x, i) => ({ x, i }))
    .filter(({ x }) => integrationFailing(x.status))
    .sort((a, b) => b.x.status.failDays - a.x.status.failDays || a.i - b.i)
    .map(({ x }) => x.name)
}

/** 줄의 상태 태그 종류 — 연결됨이면 태그가 없다(마지막 성공 시각만) */
export type IntegrationTagKind = Exclude<IntegrationState, 'CONNECTED'>

/**
 * 외부 연동 줄의 상태 태그 판정 한 곳(리뷰 R-315 · 리뷰 450 지적 1) — 연결됨은 태그 없음, 실패 중은 2일 넘으면 주황,
 * 권한 없음은 주황, 나머지(끔 · 값 없음 · 기록 없음)는 회색. 태그 글은 연결마다 다르므로 부르는 쪽(core/ui)이 고른다
 */
export function integrationTag(s: IntegrationStatus): { kind: IntegrationTagKind; warn: boolean } | null {
  if (s.state === 'CONNECTED') return null
  return { kind: s.state, warn: s.state === 'FAILING' ? integrationWarn(s.failDays) : s.state === 'DENIED' }
}
