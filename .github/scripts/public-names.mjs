// 사람 이름 검사(03-decisions 13-297 · 리뷰 R-250) — 공개 저장소의 글 · PR 제목과 본문 · 커밋 메시지에 사람 이름이 들어가지 않게 막는다.
//
// ① 호칭: "두세 글자 + 님"(앞에 한글이 붙지 않은 것)이 허용 목록 밖이면 위반. "아님" 은 글자 수로 빠진다.
// ② 이름 목록: 환경값 BLOCKED_NAMES(쉼표 구분)에 든 이름이 나오면 위반. 값이 없으면 ② 만 건너뛴다(로컬 · 바깥 fork PR).
//    두 글자 미만인 항목은 쓰지 않는다 — 한 글자는 거의 모든 글에 걸린다.
// ③ PR 본문의 "Requested by" 줄은 위반. 자동으로 지우지 않는다(작업 흐름은 읽기 권한만).
//
// **알림에는 이름을 찍지 않는다** — 파일 · 줄, "PR 본문 n번째 줄" 처럼 자리와 종류만 보인다. CI 기록도 공개다.
// 구조 테스트(tests/arch/public-names.test.ts)이 같은 함수로 저장소 글을 본다. CI(.github/workflows/names.yml)는 이 파일을 직접 돌린다.
// 커밋 메시지는 작업 흐름이 git 으로 뽑아 파일(COMMITS_FILE)로 넘긴다 — 여기서 바깥 명령을 부르지 않는다.

import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** 일반 호칭 — 사람 이름이 아니다(public-names-survey 3절). */
export const ALLOWED = ['회원님', '고객님', '사용자님', '관리자님', '운영자님', '담당자님']

/** 저장소 글로 보는 파일 — 13-297 완료 조건의 여섯 종류. 캡처 그림은 확장자로 빠진다. */
export const TEXT_FILE = /\.(md|ts|tsx|json|ya?ml|html)$/
/** 저장소에 넣지 않는 폴더(.gitignore) — 설치한 라이브러리 · 빌드 · 테스트 결과. 내려받은 글은 저장소 글이 아니다. */
const SKIP_DIR = new Set(['.git', 'node_modules', '.next', 'out', 'build', 'coverage', 'test-results', 'playwright-report', '.vercel', '.next-profiles'])
const SKIP_FILE = new Set(['package-lock.json', 'next-env.d.ts'])

const HONORIFIC = /(?<![가-힣])[가-힣]{2,3}님/g

/** 쉼표로 나눈 이름 목록. 앞뒤 빈칸을 지우고 두 글자 미만은 뺀다. */
export function readNames(raw) {
  return (raw ?? '').split(',').map((s) => s.trim()).filter((s) => [...s].length >= 2)
}

/**
 * 글 하나를 본다. 위반한 줄 번호와 종류만 돌려준다 — 걸린 글자는 돌려주지 않는다.
 * @param {string} text
 * @param {string[]} names
 * @returns {{ line: number, kind: '호칭' | '이름 목록' }[]}
 */
export function findIssues(text, names = []) {
  const out = []
  text.split(/\r?\n/).forEach((l, i) => {
    for (const m of l.matchAll(HONORIFIC)) {
      if (!ALLOWED.includes(m[0])) { out.push({ line: i + 1, kind: '호칭' }); break }
    }
    if (names.some((n) => l.includes(n))) out.push({ line: i + 1, kind: '이름 목록' })
  })
  return out
}

/** PR 본문의 "Requested by" 줄(자동으로 붙는 줄). 줄 번호만. */
export function requestedByLines(body) {
  return body.split(/\r?\n/).flatMap((l, i) => (/^\s*[*_>-]*\s*Requested by\b/i.test(l) ? [i + 1] : []))
}

/**
 * 저장소의 검사 대상 파일. 폴더를 직접 훑는다 — 바깥 명령을 부르지 않는다(06-tech-choices "금지 구문").
 * 읽지 못한 폴더는 던진다 — 판정하지 못한 입력은 위반이다(07-pitfalls 56).
 */
export function repoFiles(root, dir = '') {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = dir ? `${dir}/${e.name}` : e.name
    if (e.isDirectory()) return SKIP_DIR.has(e.name) ? [] : repoFiles(root, rel)
    return e.isFile() && TEXT_FILE.test(e.name) && !SKIP_FILE.has(e.name) ? [rel] : []
  }).sort()
}

/** 저장소 글 전체. "파일:줄 종류" 목록. */
export function scanRepo(root, names = []) {
  return repoFiles(root).flatMap((f) => findIssues(readFileSync(join(root, f), 'utf8'), names).map((p) => `${f}:${p.line} ${p.kind}`))
}

/**
 * base..head 의 커밋 메시지. "커밋 abc1234 n번째 줄 종류" 목록.
 * 입력은 작업 흐름이 `git log --format='%H%x00%B%x01' base..head` 로 뽑은 글이다.
 */
export function scanCommits(raw, names = []) {
  return raw.split('\x01').map((s) => s.replace(/^\n/, '')).filter(Boolean).flatMap((s) => {
    const [sha, msg = ''] = s.split('\0')
    return findIssues(msg, names).map((p) => `커밋 ${sha.slice(0, 7)} ${p.line}번째 줄 ${p.kind}`)
  })
}

/** PR 제목 · 본문. */
export function scanPr(title, body, names = []) {
  return [
    ...findIssues(title, names).map((p) => `PR 제목 ${p.kind}`),
    ...findIssues(body, names).map((p) => `PR 본문 ${p.line}번째 줄 ${p.kind}`),
    ...requestedByLines(body).map((n) => `PR 본문 ${n}번째 줄 Requested by 줄`),
  ]
}

function main() {
  const root = process.cwd()
  const env = process.env
  const names = readNames(env.BLOCKED_NAMES)
  const problems = [
    ...scanRepo(root, names),
    ...scanPr(env.PR_TITLE ?? '', env.PR_BODY ?? '', names),
    ...(env.COMMITS_FILE ? scanCommits(readFileSync(env.COMMITS_FILE, 'utf8'), names) : []),
  ]
  console.log(`사람 이름 검사 — 이름 목록 ${names.length ? '사용' : '없음(호칭만 검사)'}`)
  if (problems.length === 0) {
    console.log('통과')
    return
  }
  for (const p of problems) console.log(`::error::${p} — 사람 이름 대신 역할명(운영자 · 개발 · 디자인 · 기획)으로 고치십시오`)
  process.exit(1)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main()
