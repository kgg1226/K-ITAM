// 업데이트 확인(03-decisions 13-315 ④ · 리뷰 R-267, 05-operations "버전 내기와 업데이트 확인" · "외부 연동").
//
// 하루 한 번 공개 저장소의 릴리스 목록만 읽는다 — **보내는 값이 없다**(토큰 · 설치 버전 · 호스트 이름 · 설치처 정보 없음,
// 요청 머리의 프로그램 이름도 "K-ITAM" 뿐). 설치처가 `UPDATE_CHECK=off` 로 끄면 부르지 않는다.
// 실패는 첫 시각만 남긴다(`failSince`) — 응답 본문 · 주소를 로그에 남기지 않는다.
import { prisma } from '@/core/infra/db'
import { log } from '@/core/infra/log'
import { parseReleases, releaseRepoOf } from '@/core/domain/release'

const API = 'https://api.github.com'
/** 기다리는 시간 — 하루 한 번 도는 작업이라 의견함(3초)보다 넉넉히 */
export const RELEASE_TIMEOUT_MS = 5000

/** 테스트가 가짜 응답을 넣는 자리 */
export type ReleaseFetch = (url: string, init: RequestInit) => Promise<Response>

/** 지금 설치처가 읽을 저장소 — 끄면 null */
export const releaseRepo = (): string | null => releaseRepoOf(process.env.UPDATE_CHECK)

export type ReleaseCheckResult = { skipped: 'off' } | { ok: true; count: number } | { ok: false }

/**
 * 작업 `release-check`(매일 08:30). 성공하면 목록을 바꿔 쓰고 실패 시각을 비운다. 실패하면 목록은 그대로 두고 실패가 처음이면
 * 그 시각을 남긴다. 두 번 돌아도 결과가 같다(줄 하나를 덮어쓴다).
 */
export async function checkReleases(fetchImpl?: ReleaseFetch, now = new Date()): Promise<ReleaseCheckResult> {
  const repo = releaseRepo()
  if (!repo) return { skipped: 'off' }
  let list: ReturnType<typeof parseReleases> = null
  try {
    const url = `${API}/repos/${repo}/releases?per_page=50`
    const init: RequestInit = {
      headers: { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'K-ITAM' },
      signal: AbortSignal.timeout(RELEASE_TIMEOUT_MS),
      cache: 'no-store',
    }
    const res = fetchImpl ? await fetchImpl(url, init) : await fetch(url, init)
    if (res.ok) list = parseReleases(await res.json())
  } catch {
    list = null
  }
  const prev = await prisma.releaseCheck.findUnique({ where: { id: 1 } })
  if (list) {
    await prisma.releaseCheck.upsert({
      where: { id: 1 },
      create: { id: 1, checkedAt: now, okAt: now, failSince: null, releases: list },
      update: { checkedAt: now, okAt: now, failSince: null, releases: list },
    })
    return { ok: true, count: list.length }
  }
  const failSince = prev?.failSince ?? now
  await prisma.releaseCheck.upsert({
    where: { id: 1 },
    create: { id: 1, checkedAt: now, failSince },
    update: { checkedAt: now, failSince },
  })
  log.warn({ job: 'release-check' }, '업데이트 확인 실패')
  return { ok: false }
}
