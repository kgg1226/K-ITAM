import { describe, expect, it } from 'vitest'
import {
  DEFAULT_FEEDBACK_REPO, ISSUE_URL_MAX, compareVersions, fixedVersionOf, bundleSearchWords, cleanScreenPath, isBundleNumber, isLedgerIssue, issueBody, issueKindOf, issueLabels,
  issueNewUrl, issueNumberOf, issueTitle, isRepo, kindLabelOf, parseIssueUrl, repoStateOf, securityReportUrl, stageOf, withBundleLine,
} from '../rules'
import { ko } from '../locales/ko'

describe('의견의 순수 규칙(03-flows 24, 03-decisions 13-71)', () => {
  it('화면 경로 — 언어 앞머리 · 질의 문자열 · # 뒤를 떼고, 앱 안 경로가 아니면 버린다', () => {
    expect(cleanScreenPath('/ko/dashboard')).toBe('/dashboard')
    expect(cleanScreenPath('/ko')).toBe('/')
    expect(cleanScreenPath('/ko/people/3f1c?status=LEFT&q=김민수#top')).toBe('/people/3f1c')
    expect(cleanScreenPath('https://evil.example/ko')).toBeNull()
    expect(cleanScreenPath('//evil.example/x')).toBeNull()
    expect(cleanScreenPath('/ko/a b')).toBeNull()
    expect(cleanScreenPath('  ')).toBeNull()
    expect(cleanScreenPath(`/ko/${'a'.repeat(300)}`)!.length).toBe(200)
  })

  it('제목 · 본문 — 공개 제보 이슈의 표지(13-138): [의견] · 종류 줄 · 정해진 칸 순서 · 빈 칸은 뺀다 · 끝 줄 K-ITAM 판, 의견 번호 · 직무는 없다', () => {
    expect(issueTitle('월 환산이 ₩0')).toBe('[의견] 월 환산이 ₩0')
    expect(issueBody({ kind: 'BUG', screenPath: '/dashboard', happened: '₩0 입니다.', expected: '이번 달 비용이 나와야 합니다.', version: '0.1.0' })).toBe(
      '## 종류\n버그\n\n## 화면\n/dashboard\n\n## 무엇이 일어났는지\n₩0 입니다.\n\n## 어떻게 되어야 하는지\n이번 달 비용이 나와야 합니다.\n\n— K-ITAM 판 v0.1.0',
    )
    expect(issueBody({ kind: 'FEATURE', screenPath: null, happened: 'x', expected: '  ', version: '1.2.3' })).toBe(
      '## 종류\n기능 요청\n\n## 무엇이 일어났는지\nx\n\n— K-ITAM 판 v1.2.3',
    )
  })

  it('설치본에서 온 제보 · 종류 줄(13-140) — 정해진 셋과 정확히 맞을 때만, 그 밖의 글은 라벨이 되지 않는다', () => {
    const body = issueBody({ kind: 'DEFECT', screenPath: null, happened: 'x', expected: null, version: '0.1.0' })
    expect(isLedgerIssue('[의견] 제목', body)).toBe(true)
    expect(isLedgerIssue('[의견] 제목', `${body}\n\n묶음: #12`)).toBe(true)
    expect(isLedgerIssue('제목', body)).toBe(false)
    expect(isLedgerIssue('[의견] 제목', `${body}\n덧붙인 줄`)).toBe(false)
    expect(isLedgerIssue('[의견] 제목', '— K-ITAM 판 v0.1')).toBe(false)
    expect(issueKindOf(body)).toBe('DEFECT')
    // 이슈 양식은 ### 머리와 빈 줄
    expect(issueKindOf('### 종류\n\n기능 요청\n\n### 화면\n\n_No response_')).toBe('FEATURE')
    for (const bad of ['## 종류\n보안', '## 종류\nbug', '## 종류\n버그 — 급함', '## 종류\n관리자 권한', '종류: 버그', '## 화면\n버그']) {
      expect(issueKindOf(bad), bad).toBeNull()
    }
    expect(kindLabelOf('BUG')).toBe('bug')
  })

  it('라벨 — from-ledger + 종류, 보안은 없음', () => {
    expect(issueLabels('BUG')).toEqual(['from-ledger', 'bug'])
    expect(issueLabels('DEFECT')).toEqual(['from-ledger', 'defect'])
    expect(issueLabels('FEATURE')).toEqual(['from-ledger', 'feature'])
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

  it('묶음 현황 글 — 고쳐졌으면 "판 vX.Y.Z 에서 고쳐짐", 이 설치본이 낮으면 "— 업데이트하십시오"', () => {
    const base = { number: 12, closed: true }
    expect(ko.bundleStatus({ ...base, stage: '고침 v1.4.0', fixedIn: '1.4.0', updateNeeded: true })).toBe('묶음 #12 · 판 v1.4.0 에서 고쳐짐 — 업데이트하십시오')
    expect(ko.bundleStatus({ ...base, stage: '고침 v1.4.0', fixedIn: '1.4.0', updateNeeded: false })).toBe('묶음 #12 · 판 v1.4.0 에서 고쳐짐')
    expect(ko.bundleStatus({ number: 12, closed: false, stage: '개발 중', fixedIn: null, updateNeeded: false })).toBe('묶음 #12 · 지금 단계: 개발 중')
  })
})
