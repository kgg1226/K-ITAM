'use client'

import { TASK_GUIDE_EVENT } from '@/core/domain/task-guide'

/**
 * 시작 순서 머리의 "업무 안내"(screens/lifecycle-dashboard "시작 순서", 리뷰 R-343) — 화면을 옮기지 않고 머리 검색 칸의 업무 안내 목록을 연다.
 * 검색 칸은 core 의 머리에 있고 이 모듈은 그것을 모르므로 창 이벤트(`TASK_GUIDE_EVENT`)로 알린다
 */
export function StartOrderGuide({ label }: { label: string }) {
  return (
    <button type="button" className="start-order__guide" onClick={() => window.dispatchEvent(new Event(TASK_GUIDE_EVENT))}>
      {label}
    </button>
  )
}
