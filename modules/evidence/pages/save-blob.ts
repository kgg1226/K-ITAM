/**
 * 응답 묶음을 파일로 저장하고 임시 주소를 곧바로 해제한다 — 서버에 다시 묻지 않고, 메모리에 남기지 않는다(03-decisions 11-2 · 13-390).
 * 즉시 내보내기와 월별 묶음의 기간 다운로드가 같이 쓴다.
 */
export function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.hidden = true
  document.body.append(a)
  a.click()
  a.remove()
  // 클릭이 내려받기를 시작한 다음 차례에 해제한다 — 같은 차례에 해제하면 일부 브라우저가 저장하지 못한다
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
