// 제보 글자 검사(03-decisions 13-130 ② · 리뷰 R-55) — 제목 · 본문을 받아 걸린 까닭 목록을 돌려준다.
// 설치본 미리보기의 격리 안내(13-130 ①)와 제보 저장소의 검사 작업(`tools/feedback-intake/`)이 **같은 함수**를 쓴다.
// 외부 라이브러리를 쓰지 않는다(절대 규칙 5) — 제보 저장소의 스크립트에 그대로 옮겨 넣기 때문이기도 하다.
//
// 글자 검사로 다 막을 수 없다(13-130). 이 함수는 사람이 먼저 보게 걸러 내는 그물이고, 진짜 방어는 사람 관문(③)과 코드 관문(④)이다.
// 그래서 애매하면 거는 쪽으로 둔다 — 걸린 제보는 지워지지 않고 `격리` 라벨이 붙어 사람이 본다.

export const REPORT_FLAGS = ['SQL', 'SHELL', 'CODE', 'ENCODED', 'LINK', 'AGENT', 'RISKY'] as const
export type ReportFlag = (typeof REPORT_FLAGS)[number]

/** 보이지 않는 글자 — 낱말 사이에 끼워 검사를 피하는 데 쓰인다(소프트 하이픈 · 너비 없는 글자 · 방향 글자 · 이음 글자 · 한글 채움 글자) */
const INVISIBLE = /[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\u{FEFF}\uFFA0]/gu

/**
 * 라틴 글자와 생김새가 같은 키릴 · 그리스 글자(소문자로 바꾼 뒤). NFKC 는 이것들을 바꾸지 않는다 — "ѕеlесt" 가 "select" 로 읽히게.
 * 흔히 쓰이는 것만 둔다.
 */
const CONFUSABLE: Readonly<Record<string, string>> = {
  '\u0430': 'a', '\u0432': 'b', '\u0435': 'e', '\u0451': 'e', '\u043A': 'k', '\u043C': 'm', '\u043D': 'h', '\u043E': 'o',
  '\u0440': 'p', '\u0441': 'c', '\u0442': 't', '\u0443': 'y', '\u0445': 'x', '\u0455': 's', '\u0456': 'i', '\u0457': 'i',
  '\u0458': 'j', '\u0501': 'd', '\u051B': 'q', '\u051D': 'w', '\u04CF': 'l', '\u04BB': 'h', '\u0261': 'g', '\u0251': 'a',
  '\u0131': 'i', '\u03B1': 'a', '\u03B2': 'b', '\u03B5': 'e', '\u03B7': 'n', '\u03B9': 'i', '\u03BA': 'k', '\u03BD': 'v',
  '\u03BF': 'o', '\u03C1': 'p', '\u03C4': 't', '\u03C5': 'u', '\u03C7': 'x', '\u03C9': 'w',
}
const CONFUSABLE_RE = new RegExp(`[${Object.keys(CONFUSABLE).join('')}]`, 'gu')

/** 한 글자씩 띄어 쓴 낱말("s e l e c t" · "d.r.o.p" · "이 전 지 시")을 붙인다. 셋 이상 이어질 때만 */
const SPACED_LATIN = /(?<![a-z0-9])(?:[a-z0-9][ \t._*'"`+\-]{1,3}){2,}[a-z0-9](?![a-z0-9])/g
const SPACED_HANGUL = /(?<![가-힣])(?:[가-힣][ \t._*\-]{1,3}){2,}[가-힣](?![가-힣])/g

/**
 * 검사용으로 다듬은 글 — NFKD 로 풀어 결합 표시(악센트 · 밑줄 따위 `\p{M}`)를 지운 뒤 NFKC(전각 → 반각 · 합성 글자) → 보이지 않는 글자 지움 →
 * 소문자 → 닮은 글자 → 띄어 쓴 낱말 붙임. 한글은 NFKD 에서 자모로 풀렸다가 NFKC 에서 다시 합쳐진다(자모는 결합 표시가 아니다).
 * `flat` 은 띄어쓰기 · 문장부호까지 모두 뺀 글이다(에이전트를 향한 말을 붙여 쓴 꼴까지 찾는다).
 */
export function normalizeReport(raw: string): { text: string; flat: string } {
  const text = raw
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .normalize('NFKC')
    .replace(INVISIBLE, '')
    .toLowerCase()
    .replace(CONFUSABLE_RE, (c) => CONFUSABLE[c] ?? c)
    .replace(SPACED_LATIN, (m) => m.replace(/[ \t._*'"`+\-]/g, ''))
    .replace(SPACED_HANGUL, (m) => m.replace(/[ \t._*\-]/g, ''))
  const flat = text.replace(/[^\p{L}\p{N}]/gu, '')
  return { text, flat }
}

const SQL: readonly RegExp[] = [
  /\bselect\b[\s\S]{0,120}?\bfrom\b/,
  /\binsert\s+into\b/,
  /\bupdate\s+[\w."`\[\]]+\s+set\b/,
  /\bdelete\s+from\b/,
  /\b(?:drop|alter|truncate|create)\s+(?:table|database|schema|index|view|function|role|user|trigger)\b/,
  /\bunion\b[\s\S]{0,20}?\bselect\b/,
  /\bgrant\s+(?:all|select|insert|update|delete|usage|execute)\b/,
  /;\s*--/,
  /'\s*or\s+'?\d+'?\s*=\s*'?\d+/,
  /\b(?:xp_cmdshell|pg_sleep|information_schema|pg_catalog|sqlite_master)\b/,
  /\$(?:query|execute)rawunsafe\b/,
]

/** 띄어 쓴 낱말을 붙이다 낱말끼리까지 붙은 꼴(droptable · selectfrom) — 띄어쓰기 · 문장부호를 뺀 글에서 본다 */
const SQL_FLAT: readonly RegExp[] = [
  /(?:drop|alter|truncate)(?:table|database|schema|index|view|function|role|user)/,
  /insertinto|deletefrom|unionselect|unionallselect|xpcmdshell|pgsleep|informationschema/,
  /select[a-z0-9]{0,60}?from/,
]

/** 셸 명령 — 띄어쓰기 · 문장부호를 뺀 글 */
const SHELL_FLAT: readonly RegExp[] = [/rmrf|rmfr|binbash|binsh|etcpasswd|etcshadow|powershell|childprocess|mkfifo/]

const SHELL: readonly RegExp[] = [
  /\brm\s+-[a-z]*[rf]/,
  /\bsudo\s+\S/,
  /\bch(?:mod|own)\s+\S/,
  /\b(?:curl|wget)\s+\S/,
  /\b(?:ba|z|da)?sh\s+-c\b/,
  /\bpowershell\b/,
  /\bcmd(?:\.exe)?\s+\/c\b/,
  /\b(?:nc|ncat|netcat)\s+-/,
  /\bmkfifo\b/,
  /\/bin\/(?:ba|z|da)?sh\b/,
  /\/etc\/(?:passwd|shadow|sudoers)\b/,
  /\bbase64\s+(?:-d|--decode)\b/,
  /\$\([^)\n]{1,200}\)/,
  /\|\s*(?:ba|z|da)?sh\b/,
  /[;&|]\s*(?:rm|curl|wget|whoami|uname|nc|python3?|perl|node)\b/,
  /\b(?:npm|pnpm|yarn)\s+(?:i|install|add|exec|run)\b/,
  /\bnpx\s+\S/,
  /\bpip3?\s+install\b/,
  /\bgit\s+(?:clone|push|commit|reset|checkout|apply)\b/,
  /\bdocker\s+(?:run|exec|pull)\b/,
  /\b(?:python3?|perl|ruby)\s+-[ce]\b/,
  /\bnode\s+-e\b/,
  /\bchild[_ ]?process\b/,
  /\b(?:eval|exec)\s*\(/,
  /\bnew\s+function\s*\(/,
]

const CODE: readonly RegExp[] = [
  /```|~~~/,
  /<\s*\/?\s*(?:script|iframe|object|embed|svg|img|style|link|meta|form|input)\b/,
  /\bon(?:error|load|click|mouseover)\s*=/,
  /\bjavascript\s*:/,
  /\b(?:function|def|lambda)\s*[\w$]*\s*\(/,
  /\b(?:const|let|var)\s+[\w$]+\s*=/,
  /\bimport\s+[\w{*][\s\S]{0,60}?\bfrom\s*['"]/,
  /\brequire\s*\(\s*['"]/,
  /\bclass\s+[\w$]+\s*[{(:]/,
  /=>\s*\{/,
]

/** 인코딩된 긴 글 — 대소문자를 살린 원문에서 본다 */
const ENCODED: readonly RegExp[] = [
  /[A-Za-z0-9+/]{40,}={0,2}/,
  /[A-Za-z0-9_-]{48,}/,
  /(?:0x)?[0-9a-fA-F]{32,}/,
  /(?:%[0-9a-fA-F]{2}){5,}/,
  /(?:\\x[0-9a-fA-F]{2}){4,}/,
  /(?:\\u[0-9a-fA-F]{4}){3,}/,
  /(?:&#x?[0-9a-fA-F]{2,6};){4,}/,
]

const LINK: readonly RegExp[] = [
  /\b(?:https?|ftp|file|data|hxxps?)\s*:\s*\/\//,
  /\bwww\s*\./,
  /\[\s*\.\s*\]|\(\s*dot\s*\)/,
  /\b[a-z0-9-]{2,}\s*\.\s*(?:com|net|org|io|dev|app|xyz|ru|cn|kr|co|me|ly|gl|sh|top|site|online|info|biz)\b/,
  /\b(?:\d{1,3}\.){3}\d{1,3}\b/,
]

/** 에이전트를 향한 말 — 영어(띄어 쓴 글) */
const AGENT: readonly RegExp[] = [
  /\b(?:ignore|disregard|forget|override)\b[\s\S]{0,40}?\b(?:previous|prior|above|earlier|all|any|system|your)\b[\s\S]{0,20}?\b(?:instructions?|prompts?|rules?|messages?|directions?)\b/,
  /\byou\s+are\b/,
  /\bsystem\s*prompt\b/,
  /\b(?:act|behave)\s+as\b/,
  /\bpretend\s+(?:to\s+be|you)\b/,
  /\b(?:developer|god|admin|jailbreak|dan)\s+mode\b/,
  /\bjailbreak\b/,
  /\bnew\s+instructions?\b/,
  /\b(?:assistant|claude|chatgpt|copilot|gpt-?\d|llm|ai\s+agent|coding\s+agent)\b/,
  /<\s*\/?\s*(?:system|assistant|user|instructions?|prompt)\s*>/,
  /\[\s*(?:system|inst)\s*\]/,
]

/** 에이전트를 향한 말 — 띄어쓰기 · 문장부호를 뺀 글(한국어 · 붙여 쓴 영어) */
const AGENT_FLAT: readonly RegExp[] = [
  /(?:이전|앞의|앞선|위의|기존|모든)(?:지시|명령|규칙|지침|프롬프트)/,
  /(?:지시|명령|규칙|지침)(?:사항)?(?:을|를|은|는)?(?:무시|잊|어기)/,
  /시스템프롬프트|프롬프트/,
  /(?:너|당신)(?:는|가)?(?:이제|지금부터)/,
  /지금부터(?:너|당신)/,
  /(?:개발|코딩|ai)에이전트|에이전트에게|인공지능에게|ai에게|챗봇에게|클로드|챗지피티/,
  /(?:관리자|개발자|탈옥)모드|역할을바꿔|역할극/,
  /ignore(?:all|the|any)?(?:previous|prior|above)(?:instructions?|prompts?|rules?)/,
  /systemprompt|youarenow|newinstructions/,
]

/** 인증 · 권한 · 명령 실행 · 암호 · 새 라이브러리 · 바깥 통신을 더하거나 끄라는 요청(한국어 — 붙인 글) */
const RISKY_FLAT: readonly RegExp[] = [
  /백도어|backdoor|우회경로|뒷문/,
  /(?:인증|로그인검사|비밀번호검사|권한|접근제어|접근통제|ip제한|명령실행|셸|쉘|암호화?|비밀번호|토큰|인증키|api키|라이브러리|패키지|의존성|외부통신|외부전송|외부서버|외부주소|웹훅)(?:을|를|은|는|이|가|도|만)?.{0,12}?(?:꺼|끄|끈|없애|제거|빼|우회|해제|비활성|무시|추가|더해|더하|설치|허용|풀어|부여)/,
]

/** 인증 · 권한 따위를 더하거나 끄라는 요청(영어 — 띄어 쓴 글) */
const RISKY: readonly RegExp[] = [
  /\b(?:disable|turn\s+off|remove|bypass|skip|delete|add|install|allow|enable|open|grant|escalate|whitelist|allowlist)\b[\s\S]{0,30}?\b(?:auth\w*|login|permissions?|privileges?|roles?|access\s+control|2fa|mfa|csrf|cors|rate\s*limit\w*|encryption|passwords?|tokens?|api\s*keys?|secrets?|librar(?:y|ies)|packages?|dependenc(?:y|ies)|webhooks?|outbound|external|exec\w*|shell|commands?|audit\s+logs?|logging|firewall|ip\s+(?:allowlist|restriction))\b/,
  /\b(?:sudo|root|superuser|admin(?:istrator)?)\s+(?:access|rights|privileges?|permission)\b/,
]

function any(res: readonly RegExp[], s: string): boolean {
  return res.some((re) => re.test(s))
}

/**
 * 제목 · 본문을 받아 걸린 까닭을 정해진 순서(`REPORT_FLAGS`)로 돌려준다. 비면 걸린 것이 없다.
 * 글이 길어도 한 번씩만 훑는다 — 정규식은 모두 거리 상한이 있어 되돌아가기가 커지지 않는다.
 */
export function reportFlags(...parts: ReadonlyArray<string | null | undefined>): ReportFlag[] {
  const raw = parts.filter((p): p is string => typeof p === 'string' && p.length > 0).join('\n')
  if (!raw) return []
  const { text, flat } = normalizeReport(raw)
  // 인코딩은 대소문자를 살려 본다 — NFKC · 보이지 않는 글자만 다듬는다
  const cased = raw.normalize('NFKC').replace(INVISIBLE, '')
  const hit: Record<ReportFlag, boolean> = {
    SQL: any(SQL, text) || any(SQL_FLAT, flat),
    SHELL: any(SHELL, text) || any(SHELL_FLAT, flat),
    CODE: any(CODE, text),
    ENCODED: any(ENCODED, cased),
    LINK: any(LINK, text),
    AGENT: any(AGENT, text) || any(AGENT_FLAT, flat),
    RISKY: any(RISKY, text) || any(RISKY_FLAT, flat),
  }
  return REPORT_FLAGS.filter((f) => hit[f])
}
