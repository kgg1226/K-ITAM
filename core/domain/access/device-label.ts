// User-Agent 에서 사람이 알아볼 브라우저·OS 이름만 뽑는다. 순수 함수.
//
// 지문을 만들지 않는다(02-data-model login_log). 판별이 틀려도 보안 판단에 쓰지 않으므로
// 해가 없다 — 로그인 이력에서 "어느 기기였나" 를 사람이 짐작하게 돕는 이름일 뿐이다.

const BROWSERS: [RegExp, string][] = [
  [/Edg\//, 'Edge'],
  [/Whale\//, 'Whale'],
  [/SamsungBrowser\//, 'Samsung Internet'],
  [/OPR\//, 'Opera'],
  [/Firefox\//, 'Firefox'],
  [/Chrome\//, 'Chrome'],
  [/Safari\//, 'Safari'],
]

const SYSTEMS: [RegExp, string][] = [
  [/Windows NT/, 'Windows'],
  [/iPhone|iPad|iPod/, 'iOS'],
  [/Android/, 'Android'],
  [/Mac OS X|Macintosh/, 'macOS'],
  [/CrOS/, 'ChromeOS'],
  [/Linux/, 'Linux'],
]

export function deviceLabel(userAgent: string | null): string {
  if (!userAgent) return '알 수 없는 기기'
  const browser = BROWSERS.find(([re]) => re.test(userAgent))?.[1]
  const system = SYSTEMS.find(([re]) => re.test(userAgent))?.[1]
  if (!browser && !system) return '알 수 없는 기기'
  return [browser, system].filter(Boolean).join(' · ')
}
