/**
 * **Enter 로 보내는 칸의 판정 하나**(rulebook/04-ui "Enter 로 보내는 칸", 리뷰 52) — 검색 칸 · 자산 찾기처럼
 * `onKeyDown` 에서 Enter 로 보내는 곳은 모두 이 함수를 지난다.
 *
 * 한글처럼 글자를 조합해 넣는 입력기에서 **조합 중의 Enter 는 "글자 확정"** 이다. 그때 보내면 마지막 글자가
 * 빠진 채 보내거나, 확정 뒤 Enter 로 한 번 더 보낸다. 조합 중이면 `isComposing` 이 참이다. 일부 브라우저(사파리)는
 * 확정 Enter 의 keydown 에서 이 값이 먼저 풀려 `keyCode` 229(입력기가 처리한 키)만 남으므로 둘 다 본다.
 * 229 는 Enter 일 때만 본다 — 모바일 화면 키보드는 다른 글자에도 229 를 쓴다.
 */
export type EnterKeyEvent = {
  key: string
  keyCode: number
  nativeEvent: { isComposing: boolean }
}

/** 보내도 되는 Enter 인가 — 조합 중이 아닌 Enter 만 참이다. 조합 중이면 아무것도 하지 않는다(입력기가 그 키를 쓴다). */
export function isSendEnter(e: EnterKeyEvent): boolean {
  return e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229
}
