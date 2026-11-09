// 파일 크기 표기. 첨부 목록과 내보내기 목록이 같은 모양으로 쓴다.
// toLocaleString 을 쓰지 않는다 — 서버와 브라우저의 표기가 갈린다(rulebook 04-ui).

export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}
