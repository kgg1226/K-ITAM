'use client'

import { createContext, useContext } from 'react'

/**
 * 자산 등록 칸과 그 안의 조각(`asset.new`)을 잇는 한 줄(03-decisions 13-198 · 리뷰 R-112, 04-architecture `asset.new`).
 *
 * "취득일" 칸은 `cost`(층 2)의 조각이고 "내용연수 만료" 칸은 등록 칸(`lifecycle`, 층 1)의 것이다. 분류 · 취득일이 모두 있으면 내용연수 만료를
 * 미리 채우려면 등록 칸이 취득일을 알아야 하는데, `lifecycle` 은 `cost` 를 import 할 수 없다. 그래서 등록 칸이 이 문맥으로 받는 함수를 내리고,
 * 조각이 적은 날(ISO, 비우면 `''`)을 알린다. 저장할 값은 이 길로 가지 않는다 — 조각이 `extra.cost` 숨은 칸으로 폼에 싣는다.
 */
export const AcquiredOnBridge = createContext<((iso: string) => void) | null>(null)

/** 조각이 부른다 — 등록 칸 밖(문맥이 없음)에서는 아무 일도 하지 않는다 */
export function useAcquiredOnReport(): (iso: string) => void {
  return useContext(AcquiredOnBridge) ?? (() => {})
}
