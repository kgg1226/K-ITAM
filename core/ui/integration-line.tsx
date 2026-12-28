import type { ReactNode } from 'react'
import { integrationTag, type IntegrationStatus, type IntegrationTagKind } from '@/core/domain/integration'
import { endpointText as t } from '@/core/locales/ko'
import { showDate } from './date'

/**
 * 외부 연동 줄 하나의 공통 꼴(03-decisions 13-278 · 13-383 · 리뷰 R-315 · 리뷰 450 지적 1). 상태는 R-314 의 한 틀 값
 * (`IntegrationStatus` — `integrationsOf(ctx)` 가 모은 것)에서 읽고, 태그 판정은 `core/domain` 의 `integrationTag` 하나다.
 *
 *   이름 │ [앞칸: 공급자 이름 · 키 태그] [상태 태그] [마지막 성공] [뒤칸: 새 버전 · 메뉴] [서버 설정]
 *        │ (아래 줄: 갈래 · 원장에 없는 이메일 등)
 *
 * 끔(`OFF`)이면 상태 태그만 — 앞칸 · 마지막 성공 · 뒤칸을 그리지 않는다(`always` 는 끔에도 그린다 — 연결 정보 메뉴).
 * 연결마다 다른 태그 글은 `words` 로 받는다(예 "수집 실패 · n일" · "대조 실패 · n일" · "확인 실패 · n일").
 */

/** 상태 태그 글 — 값 없음 · 권한 없음을 비우면 끔의 글 · 공통 "권한 없음" 을 쓴다 */
export type IntegrationWords = {
  OFF: string
  NOT_SET?: string
  NO_HISTORY: string
  DENIED?: string
  failing: (days: number) => string
}

const wordOf = (kind: IntegrationTagKind, s: IntegrationStatus, w: IntegrationWords): string => {
  switch (kind) {
    case 'FAILING': return w.failing(s.failDays)
    case 'NOT_SET': return w.NOT_SET ?? w.OFF
    case 'DENIED': return w.DENIED ?? t.denied
    default: return w[kind]
  }
}

/** 상태 태그만 — 메신저 연결 칸처럼 줄 모양이 다른 곳도 같은 판정 · 같은 색을 쓴다 */
export function IntegrationTagView({ status, words }: { status: IntegrationStatus; words: IntegrationWords }) {
  const tag = integrationTag(status)
  if (!tag) return null
  return <span className={tag.warn ? 'tag tag--late' : 'tag tag--quiet'}>{wordOf(tag.kind, status, words)}</span>
}

export function IntegrationLine({ id, label, status, words, head = null, last, lastClass = 'num form-help', tail = null, always = null, server = null, sub = null, top = false }: {
  id?: string
  label: ReactNode
  status: IntegrationStatus
  words: IntegrationWords
  /** 앞칸 — 공급자 이름 · 키 태그. 끔이면 그리지 않는다 */
  head?: ReactNode
  /** 마지막 성공 글 — 연결됨 · 실패 중이고 마지막 성공이 있을 때만. 비우면 그리지 않는다(아래 줄이 시각을 보이는 연결) */
  last?: (at: string, s: IntegrationStatus) => string
  lastClass?: string
  /** 뒤칸 — 새 버전 태그 · 키 메뉴. 끔이면 그리지 않는다 */
  tail?: ReactNode
  /** 끔에도 그리는 뒤칸 — 연결 정보 입력 메뉴 */
  always?: ReactNode
  /** 줄 끝 "서버 설정" 태그(`ServerTag`) — 화면에서 바꾸는 칸이 없는 연결만 */
  server?: ReactNode
  /** 아래 줄 — 있으면 두 줄 꼴(`integration-stack`) */
  sub?: ReactNode
  top?: boolean
}) {
  const off = status.state === 'OFF'
  const showLast = !off && last && status.lastOkAt && (status.state === 'CONNECTED' || status.state === 'FAILING')
  const row = (
    <div className="integration-row">
      {!off && head}
      <IntegrationTagView status={status} words={words} />
      {showLast && <span className={lastClass}>{last(showDate(status.lastOkAt!, { time: true }), status)}</span>}
      {!off && tail}
      {always}
      {server}
    </div>
  )
  return (
    <div className={top ? 'settings__row settings__row--top' : 'settings__row'} id={id}>
      <span className="settings__label">{label}</span>
      {sub ? <div className="integration-stack">{row}{sub}</div> : row}
    </div>
  )
}

/**
 * 줄 아래 들여 쓴 갈래 한 줄(13-383 ③ · 리뷰 R-316 — "Microsoft" 줄의 PC 관리 · 시트 · 임직원 · 등록되지 않은 앱). 12px 회색 작은 글자
 * "이름 · 마지막 수집 yyyy/mm/dd HH:mm" · 실패 "이름 · 수집 실패 · n일"(2일 넘으면 주황, 마지막 성공 시각은 title) · 기록 없음 "이름 · 수집 기록 없음".
 * 판정은 줄과 같은 `integrationTag`. 끔 · 값 없음이면 그리지 않는다(쓰지 않는 기능의 갈래는 없다)
 */
export function IntegrationBranch({ id, label, status, words, last, tail = null }: {
  id?: string
  label: string
  status: IntegrationStatus
  words: Pick<IntegrationWords, 'NO_HISTORY' | 'failing'>
  /** 마지막 성공 글 — 기본 "마지막 수집 …" */
  last: (at: string) => string
  /** 끝칸 — "서버 설정" 태그 · 다른 앱 등록 태그 · "대상 아님 n개" 버튼 */
  tail?: ReactNode
}) {
  if (status.state === 'OFF' || status.state === 'NOT_SET') return null
  const tag = integrationTag(status)
  const at = status.lastOkAt ? showDate(status.lastOkAt, { time: true }) : null
  const body = status.state === 'FAILING' || status.state === 'DENIED'
    ? <span className={tag?.warn ? 'integration-sub__part is-warn' : 'integration-sub__part'} title={at ? last(at) : undefined}>{label} · {status.state === 'DENIED' ? t.denied : words.failing(status.failDays)}</span>
    : <span className="integration-sub__part">{label} · {status.state === 'CONNECTED' && at ? last(at) : words.NO_HISTORY}</span>
  return <p className="integration-sub num" id={id}>{body}{tail}</p>
}
