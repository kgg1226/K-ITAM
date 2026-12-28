// 자산 동작 요청 하나. 자산 상세의 동작 단추와 자산 목록의 일괄 처리(03-decisions ⑩ S-5, step-U U-12c)가 함께 쓴다 —
// 요청 모양을 두 곳에 따로 적으면 한쪽만 바뀐다(account 의 assign-send.ts 와 같은 까닭).
import { ko } from '../locales/ko'

export type ActionBody =
  /** 보조저장매체 표시 분류면 대여 세 칸(03-flows 28, 리뷰 R-193) */
  | { action: 'ASSIGN'; holderId: string; loan?: { approverId: string; reason: string; dueAt: string } }
  /** 공용 배정(03-flows 6 "공용 배정" · R-273) — 사람 대신 사용 조직 */
  | { action: 'ASSIGN'; sharedOrgId: string }
  | { action: 'RETURN' | 'WIPE_DONE' | 'REPAIR_IN' }
  /** 폐기 확인(R-35) — 자산번호 · 시리얼을 다시 적고 사유를 받는다 */
  | { action: 'DISPOSE'; confirmAssetNo: string; confirmSerial: string | null; reason: string }
  | { action: 'REPAIR_OUT'; repairTo: 'IN_USE' | 'WIPE_REQUIRED' }

export type ActionOutcome = { ok: true } | { ok: false; message: string }

/**
 * 한 자산에 한 동작을 보낸다. 한 건이 트랜잭션 하나다 — 여러 대를 묶어 보내지 않는다. 묶으면 한 대(재고가 아님 · 분실 처리 중)
 * 때문에 나머지도 들어가지 않는다(03-flows "여러 건을 한 번에"). 권한 · 전이표는 api 가 건마다 다시 본다.
 */
export async function sendAction(assetId: string, body: ActionBody): Promise<ActionOutcome> {
  const res = await fetch(`/api/lifecycle/assets/${assetId}/action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (res.ok) return { ok: true }
  const j = await res.json().catch(() => ({ message: ko.failed }))
  return { ok: false, message: j.message ?? ko.failed }
}
