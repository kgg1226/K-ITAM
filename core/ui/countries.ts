// 나라 고르기 목록 — ISO 3166-1 alpha-2 두 글자 가운데 브라우저 · 서버의 Intl 이 이름을 아는 것(근무지 목록, 03-flows 30 · 리뷰 R-195).
// 목록을 손으로 적지 않는다 — 이름은 Intl.DisplayNames('ko') 가 준다. 나라가 아닌 묶음 코드(EU · UN · 테스트 코드)는 뺀다.

const NOT_COUNTRY = new Set(['EU', 'EZ', 'UN', 'QO', 'XA', 'XB', 'ZZ'])

export function countryOptions(): { code: string; name: string }[] {
  const names = new Intl.DisplayNames(['ko'], { type: 'region', fallback: 'none' })
  const out: { code: string; name: string }[] = []
  for (let a = 65; a <= 90; a++) {
    for (let b = 65; b <= 90; b++) {
      const code = String.fromCharCode(a, b)
      if (NOT_COUNTRY.has(code)) continue
      const name = names.of(code)
      if (name && name !== code) out.push({ code, name })
    }
  }
  // 대한민국을 맨 앞에 — 근무지는 거의 국내다
  out.sort((x, y) => (x.code === 'KR' ? -1 : y.code === 'KR' ? 1 : x.name.localeCompare(y.name, 'ko')))
  return out
}

/** 나라 이름 — 모르는 코드는 코드 그대로 */
export function countryName(code: string): string {
  try { return new Intl.DisplayNames(['ko'], { type: 'region' }).of(code) ?? code } catch { return code }
}
