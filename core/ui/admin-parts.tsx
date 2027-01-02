'use client'

import { adminText as t } from '@/core/locales/ko'

// 최고 관리자 설정의 클라이언트 조각이 함께 쓰는 것 — 요청 보내기 · 임시 비밀번호 상자.

export async function sendAdmin(url: string, method: string, body: unknown): Promise<{ ok: true; json: unknown } | { ok: false; message: string }> {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  if (!res.ok) {
    const j = (await res.json().catch(() => null)) as { message?: string } | null
    return { ok: false, message: j?.message ?? t.failed }
  }
  return { ok: true, json: res.status === 204 ? null : await res.json().catch(() => null) }
}

/** 임시 비밀번호 — 한 번만 보인다(07-permissions "계정은 어디서 생기나"). */
export function TempPassword({ value, onClose }: { value: string | null; onClose: () => void }) {
  return (
    <div className="band band--info admin__temp" role="status">
      <div>
        <b>{t.tempTitle}</b>
        {value ? (
          <>
            <p className="admin__temp-value"><code>{value}</code></p>
            <p>{t.tempHelp}</p>
          </>
        ) : (
          <p>{t.tempNone}</p>
        )}
      </div>
      <button type="button" className="btn" onClick={onClose}>{t.close}</button>
    </div>
  )
}
