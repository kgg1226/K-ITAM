'use client'

import type { Level } from '@/core/domain/auth/ctx'
import { LEVEL_LABEL } from '@/core/locales/ko'

/**
 * 권한 단계 고르기 — 없음 · 조회 · 수정 · 삭제(시안 SuperAdminUsers · SuperAdminGroups). 위 단계가 아래를 포함한다.
 * **그 항목에 없는 단계는 줄을 그어 고를 수 없게 한다**(07-permissions "권한 항목과 단계"). `min` 아래도 고를 수 없다 —
 * 그룹에서 받은 단계를 개인별로 낮출 수 없다.
 */
export function LevelSeg({
  label, value, max, min = 0, disabled = false, onChange,
}: {
  label: string
  value: Level
  max: Level
  min?: Level
  disabled?: boolean
  onChange: (lv: Level) => void
}) {
  return (
    <div className="lv-seg" role="group" aria-label={label}>
      {([0, 1, 2, 3] as Level[]).map((lv) => {
        const absent = lv > max
        return (
          <button
            key={lv}
            type="button"
            className={['lv-seg__b', lv === value ? 'on' : '', absent ? 'lv-seg__b--absent' : ''].filter(Boolean).join(' ')}
            aria-pressed={lv === value}
            disabled={disabled || absent || lv < min}
            onClick={() => onChange(lv)}
          >
            {LEVEL_LABEL[lv]}
          </button>
        )
      })}
    </div>
  )
}
