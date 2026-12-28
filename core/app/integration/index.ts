// 모듈에 속하지 않는 외부 연동의 상태 읽기(03-decisions 13-383 ⑤ · 리뷰 R-314) — `core/slots.ts` 의 `coreIntegrations` 가 지연 로더로 부른다.
// 값은 설정 화면이 그리는 것과 같은 읽기 함수(`endpointIntegration` · `cloudIntegration` · `getMessengerStatus` · `releaseHead`)에서 온다.
// 모두 최고 관리자만 — 연동 값을 넣는 사람(외부 연동 오류 표시도 최고 관리자에게만, screens "대시보드").

import type { Ctx } from '@/core/domain/auth/ctx'
import { isSuperadmin } from '@/core/domain/auth/policy'
import type { IntegrationStatus } from '@/core/domain/integration'
import { cloudIntegration } from '@/core/app/cloud/read'
import { endpointConfigured, endpointIntegration } from '@/core/app/endpoint/read'
import { getMessengerStatus } from '@/core/app/notify/settings'
import { releaseHead } from '@/core/app/release/read'

type Ran = { state: 'NONE' } | { state: 'NO_RUN' } | { state: 'OK'; lastOkAt: string } | { state: 'FAILING'; lastOkAt: string | null; days: number }

/** 수집 기록 꼴(PC 관리 프로그램 · 클라우드)을 한 틀로 */
function fromRuns(key: string, v: Ran): IntegrationStatus {
  switch (v.state) {
    case 'NONE': return { key, state: 'OFF', lastOkAt: null, failDays: 0 }
    case 'NO_RUN': return { key, state: 'NO_HISTORY', lastOkAt: null, failDays: 0 }
    case 'OK': return { key, state: 'CONNECTED', lastOkAt: v.lastOkAt, failDays: 0 }
    case 'FAILING': return { key, state: 'FAILING', lastOkAt: v.lastOkAt, failDays: v.days }
  }
}

export async function endpointProbe(ctx: Ctx, now = new Date()): Promise<IntegrationStatus | null> {
  if (!isSuperadmin(ctx)) return null
  if (!endpointConfigured()) return { key: 'endpoint', state: 'OFF', lastOkAt: null, failDays: 0 }
  return fromRuns('endpoint', await endpointIntegration(now))
}

export async function cloudProbe(ctx: Ctx, now = new Date()): Promise<IntegrationStatus | null> {
  if (!isSuperadmin(ctx)) return null
  return fromRuns('cloud', await cloudIntegration(now))
}

export async function messengerProbe(ctx: Ctx, now = new Date()): Promise<IntegrationStatus | null> {
  if (!isSuperadmin(ctx)) return null
  const m = await getMessengerStatus(ctx, now)
  // 메신저의 상태값은 이 틀과 같다(`MessengerState`). 마지막 성공은 마지막 발송 시각 — 화면 글(한국 시각)이라 틀에는 싣지 않는다
  return { key: 'messenger', state: m.state, lastOkAt: null, failDays: m.state === 'FAILING' ? m.failDays : 0 }
}

/** 업데이트 확인 — 확인 실패만 본다. "새 버전" · "보안 업데이트 미적용" 은 연결 실패가 아니다(13-383 ④) */
export async function releaseProbe(ctx: Ctx, now = new Date()): Promise<IntegrationStatus | null> {
  if (!isSuperadmin(ctx)) return null
  const c = (await releaseHead(now)).check
  switch (c.state) {
    case 'OFF': return { key: 'release', state: 'OFF', lastOkAt: null, failDays: 0 }
    case 'NO_RUN': return { key: 'release', state: 'NO_HISTORY', lastOkAt: null, failDays: 0 }
    case 'OK': return { key: 'release', state: 'CONNECTED', lastOkAt: c.checkedAt, failDays: 0 }
    case 'FAILING': return { key: 'release', state: 'FAILING', lastOkAt: c.lastOkAt, failDays: c.days }
  }
}
