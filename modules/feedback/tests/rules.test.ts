import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import {
  DEFAULT_FEEDBACK_REPO, ID_ROUTE_PARENTS, feedbackSteps, nextFeedbackStatus, ID_ROUTE_STATIC, ISSUE_URL_MAX, compareVersions, guideRepo, fixedVersionOf, bundleSearchWords, cleanScreenPath, isBundleNumber, isInboxIssue, issueBody, issueKindOf, issueLabels,
  issueNewUrl, issueNumberOf, issueTitle, isRepo, kindLabelOf, parseIssueUrl, repoStateOf, securityReportUrl, stageOf, withBundleLine,
} from '../rules'
import { ko } from '../locales/ko'

describe('의견의 순수 규칙(03-flows 24, 03-decisions 13-71)', () => {
  it('화면 경로 — 언어 앞머리 · 질의 문자열 · # 뒤를 떼고, 앱 안 경로가 아니면 버린다', () => {
    expect(cleanScreenPath('/ko/dashboard')).toBe('/dashboard')
    expect(cleanScreenPath('/ko')).toBe('/')
    // 상세 화면의 ID 자리는 :id(13-145, 리뷰 R-60) — 예전 기대값은 '/people/3f1c' 였다
    expect(cleanScreenPath('/ko/people/3f1c?status=LEFT&q=김민수#top')).toBe('/people/:id')
    expect(cleanScreenPath('https://evil.example/ko')).toBeNull()
    expect(cleanScreenPath('//evil.example/x')).toBeNull()
    expect(cleanScreenPath('/ko/a b')).toBeNull()
    expect(cleanScreenPath('  ')).toBeNull()
    expect(cleanScreenPath(`/ko/${'a'.repeat(300)}`)!.length).toBe(200)
  })

  it('화면 경로의 ID 자리(13-145, 리뷰 R-60) — 상세 화면의 ID 는 :id, new 와 다른 화면은 그대로, 두 번 거쳐도 같다', () => {
    expect(cleanScreenPath('/ko/assets/abc123?x=1#y')).toBe('/assets/:id')
    expect(cleanScreenPath('/assets/abc/edit')).toBe('/assets/:id/edit')
    expect(cleanScreenPath('/ko/contracts/c-9/edit')).toBe('/contracts/:id/edit')
    expect(cleanScreenPath('/ko/software/s1')).toBe('/software/:id')
    expect(cleanScreenPath('/ko/import/j7')).toBe('/import/:id')
    expect(cleanScreenPath('/assets/new')).toBe('/assets/new')
    expect(cleanScreenPath('/ko/contracts/new')).toBe('/contracts/new')
    expect(cleanScreenPath('/ko/assets')).toBe('/assets')
    expect(cleanScreenPath('/settings/admin/company')).toBe('/settings/admin/company')
    // 이미 다듬은 경로(의견 창이 미리 채운 값)도 받는다 — 서버가 한 번 더 거친다
    expect(cleanScreenPath('/assets/:id/edit')).toBe('/assets/:id/edit')
    // ID 자리에 이상한 글자가 있어도 :id 로 바뀌어 남지 않는다. 다른 자리에 있으면 전처럼 버린다
    expect(cleanScreenPath('/ko/people/a"b<c')).toBe('/people/:id')
    expect(cleanScreenPath('/ko/people/x/<b>')).toBeNull()
    // `:` 는 그 자리에만 — 다른 곳에 적은 :id · 콜론은 버린다
    expect(cleanScreenPath('/dashboard/:id')).toBeNull()
    expect(cleanScreenPath('/assets/:id/a:b')).toBeNull()
  })

  it('ID 자리 목록은 앱의 상세 화면 폴더와 같다 — app/[locale]/<첫 칸>/[id] 의 첫 칸, 그 옆의 고정 화면은 ID_ROUTE_STATIC 안에', () => {
    const root = join(process.cwd(), 'app', '[locale]')
    const dirs = (p: string) => readdirSync(p).filter((n) => statSync(join(p, n)).isDirectory())
    const parents = dirs(root).filter((d) => dirs(join(root, d)).includes('[id]')).sort()
    expect(parents.length, '가드가 빈 것을 보고 있지 않다').toBeGreaterThan(0)
    expect(parents).toEqual([...ID_ROUTE_PARENTS].sort())
    for (const p of parents) {
      const statics = dirs(join(root, p)).filter((d) => d !== '[id]')
      for (const s of statics) expect(ID_ROUTE_STATIC as readonly string[], `${p}/${s} 는 ID 가 아니다 — ID_ROUTE_STATIC 에 더한다`).toContain(s)
    }
  })

  it('GitHub 로 넘어가기 전 안내 줄(13-146 · 13-154, 리뷰 R-61 · R-64) — 단추가 열릴 때만 저장소 이름, 꺼 두었거나 꼴이 틀리면 없다', () => {
    expect(guideRepo('READY', 'example-owner/example-repo')).toBe('example-owner/example-repo')
    expect(guideRepo(repoStateOf('').state, repoStateOf('').repo)).toBe(DEFAULT_FEEDBACK_REPO)
    expect(guideRepo(repoStateOf('off').state, repoStateOf('off').repo)).toBeNull()
    expect(guideRepo(repoStateOf('not a repo').state, repoStateOf('not a repo').repo)).toBeNull()
    expect(ko.githubGuide('example-owner/example-repo')).toBe(
      'github.com 의 K-ITAM 제보 저장소(example-owner/example-repo)가 새 창으로 열립니다. GitHub 계정으로 로그인해야 등록할 수 있으며, K-ITAM 은 GitHub 계정 정보를 받지 않습니다. 제보 저장소에 등록한 의견만 K-ITAM 개발에 반영됩니다.',
    )
  })

  it('제목 · 본문 — 공개 제보 이슈의 표지(13-138): [의견] · 구분 줄 · 정해진 칸 순서(13-154) · 빈 칸은 뺀다 · 끝 줄 K-ITAM 판, 의견 번호 · 직무는 없다', () => {
    expect(issueTitle('월 환산이 ₩0')).toBe('[의견] 월 환산이 ₩0')
    expect(issueBody({ kind: 'BUG', screenPath: '/dashboard', happened: '₩0 입니다.', expected: '이번 달 비용이 나와야 합니다.', version: '0.1.0' })).toBe(
      '## 구분\n버그\n\n## 발생 화면\n/dashboard\n\n## 현상\n₩0 입니다.\n\n## 기대 결과\n이번 달 비용이 나와야 합니다.\n\n— K-ITAM 버전 v0.1.0',
    )
    expect(issueBody({ kind: 'FEATURE', screenPath: null, happened: 'x', expected: '  ', version: '1.2.3' })).toBe(
      '## 구분\n기능 요청\n\n## 현상\nx\n\n— K-ITAM 버전 v1.2.3',
    )
  })

  it('설치본에서 온 제보 · 구분 줄(13-140 · 13-154) — 정해진 셋과 정확히 맞을 때만, 그 밖의 글은 라벨이 되지 않는다', () => {
    const body = issueBody({ kind: 'DEFECT', screenPath: null, happened: 'x', expected: null, version: '0.1.0' })
    expect(isInboxIssue('[의견] 제목', body)).toBe(true)
    expect(isInboxIssue('[의견] 제목', `${body}\n\n묶음: #12`)).toBe(true)
    expect(isInboxIssue('제목', body)).toBe(false)
    expect(isInboxIssue('[의견] 제목', `${body}\n덧붙인 줄`)).toBe(false)
    expect(isInboxIssue('[의견] 제목', '— K-ITAM 버전 v0.1')).toBe(false)
    expect(issueKindOf(body)).toBe('DEFECT')
    // 이슈 양식은 ### 머리와 빈 줄
    expect(issueKindOf('### 구분\n\n기능 요청\n\n### 발생 화면\n\n_No response_')).toBe('FEATURE')
    // 앞선 판이 보내는 칸 이름(## 종류) · 앞선 양식(### 종류)도 같게 본다 — 이미 깔린 설치본(13-154)
    expect(issueKindOf('## 종류\n버그\n\n## 현상\nx\n\n— K-ITAM 버전 v0.1.0')).toBe('BUG')
    expect(issueKindOf('### 종류\n\n결함\n\n### 현상\n\nx')).toBe('DEFECT')
    for (const head of ['## 구분', '### 구분', '## 종류', '### 종류']) {
      for (const bad of ['보안', 'bug', '버그 — 급함', '관리자 권한', 'help wanted']) expect(issueKindOf(`${head}\n${bad}`), `${head} ${bad}`).toBeNull()
    }
    // 머리가 아닌 줄 · 다른 머리 · 머리 이름 뒤에 다른 글이 붙은 줄은 보지 않는다
    for (const bad of ['구분: 버그', '종류: 버그', '## 발생 화면\n버그', '#### 구분\n버그', '## 구분 버그', '## 구분과 종류\n버그']) {
      expect(issueKindOf(bad), bad).toBeNull()
    }
    expect(kindLabelOf('BUG')).toBe('bug')
  })

  it('라벨 — 의견함 + 구분(13-154), 보안은 없음', () => {
    expect(issueLabels('BUG')).toEqual(['의견함', 'bug'])
    expect(issueLabels('DEFECT')).toEqual(['의견함', 'defect'])
    expect(issueLabels('FEATURE')).toEqual(['의견함', 'feature'])
    expect(issueLabels('SECURITY')).toEqual([])
  })

  it('저장소 이름 꼴 — owner/name 만', () => {
    expect(isRepo('kgg1226/assetManager_Renewal')).toBe(true)
    expect(isRepo('a/b.c-d_e')).toBe(true)
    for (const bad of ['', 'owner', 'owner/', '/name', 'o/n/x', 'https://github.com/o/n', 'o/..', 'o w/n', null, undefined]) {
      expect(isRepo(bad), String(bad)).toBe(false)
    }
  })

  it('새 이슈 주소 — 값을 모두 싸서 줄바꿈 · & · # 이 주소를 깨지 않는다', () => {
    const url = issueNewUrl('o/n', { title: '[의견] a&b&labels=x', body: '## 화면\n/x#y' })
    expect(url.startsWith('https://github.com/o/n/issues/new?')).toBe(true)
    const q = new URL(url).searchParams
    expect(q.get('title')).toBe('[의견] a&b&labels=x')
    expect(q.get('body')).toBe('## 화면\n/x#y')
    // 라벨 권한 없는 사람이 열면 GitHub 가 404 를 낸다 — labels= 를 싣지 않는다(13-140)
    expect(q.has('labels')).toBe(false)
    expect([...q.keys()]).toEqual(['title', 'body'])
    expect(ISSUE_URL_MAX).toBe(8000)
  })

  it('붙여 넣은 이슈 주소 — 그 저장소의 이슈 번호만, 같은 꼴로 다시 적는다', () => {
    expect(parseIssueUrl('https://github.com/o/n/issues/171', 'o/n')).toEqual({ url: 'https://github.com/o/n/issues/171', number: 171 })
    expect(parseIssueUrl(' https://github.com/O/N/issues/171/#issuecomment-1 ', 'o/n')).toEqual({ url: 'https://github.com/o/n/issues/171', number: 171 })
    for (const bad of [
      'https://github.com/other/n/issues/1', 'https://github.com/o/n/pull/1', 'http://github.com/o/n/issues/1',
      'https://github.com.evil/o/n/issues/1', 'https://github.com/o/n/issues/0', 'https://github.com/o/n/issues/abc', 'javascript:alert(1)',
    ]) expect(parseIssueUrl(bad, 'o/n'), bad).toBeNull()
    expect(issueNumberOf('https://github.com/o/n/issues/171')).toBe(171)
    expect(issueNumberOf(null)).toBeNull()
  })
})

describe('제보 저장소 · 묶음(03-decisions 13-129 ~ 13-131 · 리뷰 R-55)', () => {
  it('FEEDBACK_REPO — off 는 꺼 둠(대소문자 무시), 비면 기본 제보 저장소(13-137), 꼴이 틀리면 틀림, owner/name 이면 그 저장소', () => {
    expect(repoStateOf('off')).toEqual({ state: 'OFF', repo: null })
    expect(repoStateOf(' OFF ')).toEqual({ state: 'OFF', repo: null })
    expect(DEFAULT_FEEDBACK_REPO).toBe('kgg1226/K-ITAM-feedback')
    expect(repoStateOf('')).toEqual({ state: 'READY', repo: 'kgg1226/K-ITAM-feedback' })
    expect(repoStateOf(undefined)).toEqual({ state: 'READY', repo: 'kgg1226/K-ITAM-feedback' })
    expect(repoStateOf('not a repo')).toEqual({ state: 'INVALID', repo: null })
    expect(repoStateOf('https://github.com/a/b')).toEqual({ state: 'INVALID', repo: null })
    expect(repoStateOf(' example-owner/example-repo ')).toEqual({ state: 'READY', repo: 'example-owner/example-repo' })
  })

  it('비공개 취약점 신고 주소 — 질의가 없다(제목 · 본문을 싣지 않는다)', () => {
    const u = new URL(securityReportUrl('example-owner/example-repo'))
    expect(`${u.origin}${u.pathname}`).toBe('https://github.com/example-owner/example-repo/security/advisories/new')
    expect(u.search).toBe('')
  })

  it('묶음 줄 — 본문 끝에 한 줄, 이미 있으면 바꾸고, null 이면 뺀다', () => {
    expect(withBundleLine('본문\n', 12)).toBe('본문\n\n묶음: #12')
    expect(withBundleLine('본문\n\n묶음: #12', 40)).toBe('본문\n\n묶음: #40')
    expect(withBundleLine('본문\n\n묶음: #12  ', null)).toBe('본문')
    // 본문 가운데의 같은 꼴은 건드리지 않는다 — 끝 줄만
    expect(withBundleLine('묶음: #3 이 아닙니다\n둘째 줄', 5)).toBe('묶음: #3 이 아닙니다\n둘째 줄\n\n묶음: #5')
    expect([1, 999_999_999].every(isBundleNumber)).toBe(true)
    expect([0, -1, 1.5, 1e10, '3', null].some(isBundleNumber)).toBe(false)
  })

  it('찾는 낱말 — 거른 제목에서 머리 · 가린 자리 · 검색 문법 글자를 빼고 두 글자 이상 여섯까지', () => {
    expect(bundleSearchWords('[의견 #7] [이름] 노트북이 안 켜집니다')).toEqual(['노트북이', '켜집니다'])
    expect(bundleSearchWords('[의견] repo:evil label:"x" is:open -no')).toEqual(['repo', 'evil', 'label', 'is', 'open', 'no'])
    expect(bundleSearchWords('가 나 다')).toEqual([])
    expect(bundleSearchWords('하나 둘둘 셋셋 넷넷 다섯 여섯 일곱 하나')).toHaveLength(6)
  })

  it('단계 — 고침 vX.Y.Z 가 먼저, 그다음 더 나아간 단계', () => {
    expect(stageOf(['묶음', '접수'])).toBe('접수')
    expect(stageOf(['묶음', '접수', '개발 중'])).toBe('개발 중')
    expect(stageOf(['묶음', '개발 중', '고침 v1.4.0'])).toBe('고침 v1.4.0')
    expect(stageOf(['묶음', '고침 v1.4'])).toBeNull()
    expect(stageOf(['묶음'])).toBeNull()
  })

  it('고쳐진 판(13-131 ⑤ · 리뷰 92) — 고침 vX.Y.Z 의 판, 판 견주기는 자리마다(같음 · 낮음 · 높음 · 자리수 다름)', () => {
    expect(fixedVersionOf('고침 v1.4.0')).toBe('1.4.0')
    expect(fixedVersionOf('개발 중')).toBeNull()
    expect(fixedVersionOf('고침 v1.4')).toBeNull()
    expect(fixedVersionOf(null)).toBeNull()
    expect(compareVersions('1.4.0', '1.4.0')).toBe(0)
    expect(compareVersions('0.1.0', '1.4.0')).toBeLessThan(0)
    expect(compareVersions('2.0.0', '1.4.0')).toBeGreaterThan(0)
    // 글자로 견주면 0.10.0 < 0.9.0 이 된다 — 숫자로 견준다
    expect(compareVersions('0.10.0', '0.9.0')).toBeGreaterThan(0)
    expect(compareVersions('0.9.0', '0.10.0')).toBeLessThan(0)
    expect(compareVersions('1.4', '1.4.0')).toBeNull()
    expect(compareVersions('v1.4.0', '1.4.0')).toBeNull()
  })

  it('묶음 현황 글 — 고쳐졌으면 "vX.Y.Z 에서 수정됨", 이 설치본이 낮으면 "— 업데이트하십시오"', () => {
    const base = { number: 12, closed: true }
    expect(ko.bundleStatus({ ...base, stage: '고침 v1.4.0', fixedIn: '1.4.0', updateNeeded: true })).toBe('묶음 #12 · v1.4.0 에서 수정됨 — 업데이트하십시오')
    expect(ko.bundleStatus({ ...base, stage: '고침 v1.4.0', fixedIn: '1.4.0', updateNeeded: false })).toBe('묶음 #12 · v1.4.0 에서 수정됨')
    expect(ko.bundleStatus({ number: 12, closed: false, stage: '개발 중', fixedIn: null, updateNeeded: false })).toBe('묶음 #12 · 지금 단계: 개발 중')
  })
})

describe('옛 이름 · 옛 문구가 남지 않는다(03-decisions 13-154, 리뷰 R-64)', () => {
  const ROOT = process.cwd()
  /** 지난 기록 — 결정 · 질문 · 지적의 글은 그때의 말을 그대로 둔다 */
  const HISTORY = /^docs\/(?:records\/|review\/(?:01-structure|03-decisions|05-questions)\.md$)/
  /** 앞선 라벨을 새 이름으로 바꾸는 자리(라벨 정의 · 만든 파일)와 그 길을 보는 테스트만 앞선 이름을 부른다 */
  const RENAME = ['tools/feedback-intake/src/intake.ts', 'tools/feedback-intake/intake.cjs', 'tests/app/feedback-intake.test.ts']
  const SELF = 'modules/feedback/tests/rules.test.ts'
  const OLD_WORDS = ['어떻게 되어야 하는지', '어느 화면 이야기인지', '## 무엇이 일어났는지', '## 화면\n', '계정이 없으면 올리지 않아도', 'isLedgerIssue']
  const OLD_LABEL = 'from-ledger'
  /** 용어집과 거기서 분리한 문서 */
  const GLOSSARY = /^docs\/rulebook\/06-glossary(?:-[a-z]+)?\.md$/

  function files(dir: string): string[] {
    return readdirSync(join(ROOT, dir)).flatMap((n) => {
      const rel = `${dir}/${n}`
      if (n === 'node_modules' || n.startsWith('.')) return []
      if (statSync(join(ROOT, rel)).isDirectory()) return files(rel)
      return /\.(?:ts|tsx|cjs|mjs|md|yml|prisma|css)$/.test(n) ? [rel] : []
    })
  }
  /** 06-glossary 의 표에서는 "쓰지 않는 말" 칸(줄의 마지막 칸)에만 있어도 된다 */
  function onlyInLastCell(line: string, word: string): boolean {
    const cells = line.split('|').slice(1, -1)
    return cells.length > 1 && cells.slice(0, -1).every((c) => !c.includes(word))
  }

  it('코드 · 테스트 · 문서 — 칸 이름 · 안내 문장 · 함수 이름 · 라벨', () => {
    const left: string[] = []
    for (const f of ['app', 'core', 'modules', 'tools', 'tests', 'e2e', 'docs', 'prisma'].flatMap(files)) {
      if (HISTORY.test(f) || f === SELF) continue
      const lines = readFileSync(join(ROOT, f), 'utf8').split('\n')
      lines.forEach((line, i) => {
        const at = `${relative(ROOT, join(ROOT, f))}:${i + 1}`
        for (const w of OLD_WORDS.filter((w) => !w.includes('\n'))) {
          if (line.includes(w) && !(GLOSSARY.test(f) && onlyInLastCell(line, w))) left.push(`${at} ${w}`)
        }
        if (/^#{2,3} 화면\s*$/.test(line)) left.push(`${at} ## 화면`)
        if (line.includes(OLD_LABEL) && !RENAME.includes(f) && !(GLOSSARY.test(f) && onlyInLastCell(line, OLD_LABEL))) left.push(`${at} ${OLD_LABEL}`)
      })
    }
    expect(left).toEqual([])
    // 앞선 이름은 라벨 정의의 renamedFrom 한 자리뿐이다
    expect(readFileSync(join(ROOT, 'tools/feedback-intake/src/intake.ts'), 'utf8').match(/from-ledger/g)).toHaveLength(1)
  })
})

describe('버전 비교 — 업데이트 확인(core/domain/release)과 같은 결과(리뷰 R-267)', () => {
  it('두 곳의 compareVersions 가 같은 값을 돌려준다', async () => {
    const { compareVersions: core } = await import('@/core/domain/release')
    const { compareVersions: here } = await import('../rules')
    for (const [a, b] of [['0.10.0', '0.9.0'], ['1.0.0', '1.0.0'], ['0.1.0', '0.2.0'], ['v1.0.0', '1.0.0'], ['1.0', '1.0.0'], ['10000.0.0', '1.0.0']] as const) {
      expect(here(a, b)).toBe(core(a, b))
    }
  })
})

describe('의견 상세 단계 줄(13-374 ④ · 리뷰 R-306)', () => {
  it('공개 의견은 네 단계, 보안은 Git 작업 등록 없이 세 단계', () => {
    expect(feedbackSteps(true)).toEqual(['RECEIVED', 'REVIEWING', 'GIT_REGISTERED', 'DONE'])
    expect(feedbackSteps(false)).toEqual(['RECEIVED', 'REVIEWING', 'DONE'])
  })
  it('다음 단계 — 한 칸씩, 완료 · 반려면 없음', () => {
    expect(nextFeedbackStatus('RECEIVED', true)).toBe('REVIEWING')
    expect(nextFeedbackStatus('REVIEWING', true)).toBe('GIT_REGISTERED')
    expect(nextFeedbackStatus('GIT_REGISTERED', true)).toBe('DONE')
    expect(nextFeedbackStatus('REVIEWING', false)).toBe('DONE')
    expect(nextFeedbackStatus('DONE', true)).toBeNull()
    expect(nextFeedbackStatus('REJECTED', true)).toBeNull()
    expect(nextFeedbackStatus('REJECTED', false)).toBeNull()
  })
})
