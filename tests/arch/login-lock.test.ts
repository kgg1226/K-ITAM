import { describe, expect, it } from 'vitest'
import { screenSources } from './source-text'

/**
 * 로그인이 차단된 계정의 조회는 함수 하나로 한다(docs/flows/core-login.md 22 "차단된 계정", 03-decisions 13-467 · 리뷰 R-433).
 * 권한 그룹의 인원 · 알림의 수신 계정 · 최고 관리자 수가 제각각 `login_lock` 을 읽거나 빠뜨리면 퇴사자가 알림을 받거나 그룹에 남는다.
 * `core/app/account/locked.ts` 밖에서 `loginLock.findMany` 로 계정 id 목록을 읽지 않는다 — 차단 사유(`reason`)를 가리는 조회만 예외다.
 */
const HELPER = 'core/app/account/locked.ts'

describe('차단된 계정은 lockedUserIds 로만 읽는다', () => {
  const sources = screenSources((file, raw) => file !== HELPER && raw.includes('loginLock.findMany'))

  it('사유를 보지 않는 loginLock.findMany 가 없다', () => {
    const bad = sources.flatMap(({ file, text }) =>
      [...text.matchAll(/loginLock\.findMany\(([^)]*)\)/g)]
        .filter((m) => !m[1]!.includes('reason'))
        .map((m) => `${file} ${m[0]}`),
    )
    expect(bad).toEqual([])
  })

  it('알림의 수신 계정 · 권한 그룹 · 최고 관리자 수가 lockedUserIds 를 쓴다', () => {
    const uses = (file: string) => screenSources((f) => f === file)[0]!.text
    for (const file of ['core/app/notify/index.ts', 'core/app/notify/inbox.ts', 'core/app/access/admin.ts', 'core/app/record/segregation.ts']) {
      expect(uses(file), file).toMatch(/lockedUserIds\(/)
    }
  })
})
