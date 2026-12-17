// 파일로 내려주는 응답. **내려받기 지점은 이것을 쓴다** — 첨부·월간 내보내기·변경 이력.
//
// 내려받기 지점은 docs/design/07-permissions.md "내려받기 지점" 표에 있는 것뿐이다.
// tests/arch/authz.test.ts 가 이 함수를 부르는 곳과 그 표를 맞춰 본다(절대 규칙 7).

/** 따옴표 안에 넣을 이름. 엑셀·옛 브라우저가 읽는 ASCII 만 남긴다. 실제 이름은 filename* 이다. */
function asciiName(name: string): string {
  const s = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_').trim()
  return s || 'download'
}

/**
 * 늘 **내려받기**로 준다(`attachment`). 올린 HTML·SVG 가 우리 도메인에서 열리면 그 안의
 * 스크립트가 로그인한 사람의 세션으로 돈다(03-flows 16). 형식을 짐작하지 못하게 `nosniff`.
 */
export function fileResponse(
  body: Uint8Array | string,
  filename: string,
  contentType = 'application/octet-stream',
): Response {
  // Response 는 ArrayBuffer 위의 배열만 받는다. 저장소가 돌려준 배열은 SharedArrayBuffer 일 수도 있어 한 번 옮긴다.
  const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : new Uint8Array(body)
  return new Response(bytes, {
    headers: {
      'content-type': contentType,
      'content-length': String(bytes.byteLength),
      'content-disposition': `attachment; filename="${asciiName(filename)}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      'x-content-type-options': 'nosniff',
      // 증적·계약서가 공유 캐시에 남지 않게
      'cache-control': 'private, no-store',
    },
  })
}

/**
 * 화면 안 미리보기로 준다(`inline`) — **PNG · PDF 만**(네트워크 구성도, 03-flows 27). 부르는 쪽이 파일 머리(매직 바이트)로
 * 형식을 확인한 파일만 넘긴다 — 형식을 이 함수가 정하므로 올린 사람이 HTML · SVG 를 우리 도메인에서 열게 할 수 없다.
 * `nosniff` 로 브라우저가 형식을 짐작하지 않게 하고, 그림은 스크립트 · 외부 자원을 막는 CSP 를 단다.
 */
export function previewResponse(body: Uint8Array, kind: 'png' | 'pdf'): Response {
  const bytes = new Uint8Array(body)
  return new Response(bytes, {
    headers: {
      'content-type': kind === 'png' ? 'image/png' : 'application/pdf',
      'content-length': String(bytes.byteLength),
      'content-disposition': 'inline',
      'x-content-type-options': 'nosniff',
      ...(kind === 'png' ? { 'content-security-policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'" } : {}),
      'cache-control': 'private, no-store',
    },
  })
}
