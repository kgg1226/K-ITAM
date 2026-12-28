// 원장에 없는 업무 도구의 바깥 조회와 대조 규칙(03-flows 47, 03-decisions 13-359 · 리뷰 R-301).
//
// - Microsoft 365 하나다. Google 은 공급자 자체 앱을 가려낼 값이 확인된 뒤(13-359 ⑥) — 여기에 Google 코드를 두지 않는다.
// - 방향은 공급자 → 원장 하나뿐이다. **조회만** 부른다 — 공급자 API 는 공용 바탕의 `apiGet`(GET 고정) 하나로만, 토큰은 `msToken`
//   (구조 테스트 `tests/arch/seat-sync-readonly.test.ts` 가 이 파일도 본다).
// - 앱 이름 · 주소 · 응답 본문 · 자격을 오류 메시지 · 로그에 담지 않는다(절대 규칙 9) — 실패는 이유 코드로만.
// - 하나라도 끝까지 받지 못하면 예외를 던진다 — 부르는 쪽이 그날 판정을 건너뛴다(13-359 ③).
// - 저장은 `service.ts` 의 `runUnlistedApps` 가 한다. 이름 정규화 · 자동 연결 · 비슷한 이름은 DB 없이 값만 받는 순수 함수다.

import { apiGet, GRAPH, msNextUrl, msToken, SeatHttpError, SeatParseError, type MicrosoftConn, type SeatFetch } from '@/core/app/workspace/http'

/** Microsoft 가 소유한 앱의 테넌트 — "Verify first-party Microsoft applications in sign-in reports"(조사 6-1) */
export const MS_FIRST_PARTY_TENANTS: readonly string[] = ['f8cdef31-a31e-4b4a-93e4-5f571e91255a', '72f988bf-86f1-41af-91ab-2d7cd011db47']
/** Microsoft 권한 이름 — 운영 문서 · 실패 안내에 쓴다 */
export const UNLISTED_APP_PERMISSIONS = { grants: 'Directory.Read.All', apps: 'Application.Read.All' } as const
/** 한 번의 수집에서 넘지 않는 쪽 수 — 응답이 다음 쪽을 끝없이 주어도 멈춘다 */
const MAX_PAGES = 200
/** 앱 수가 이보다 많으면 받지 못한 날로 본다 — 앱마다 한 번 부르므로 끝없이 늘지 않게(03-flows 47 "수집") */
export const MAX_APPS = 1000

/** 받은 앱 하나 — 가려낸 뒤 */
export type FoundApp = { appKey: string; name: string; userCount: number; allUsers: boolean }

type Grant = { clientId: string; all: boolean; principalId: string | null }

const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() !== '' && v.length <= max ? v.trim() : null)
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** `oauth2PermissionGrant` 목록 한 쪽 — 꼴이 틀리면 읽지 못한 것으로 본다 */
export function parseGrantsPage(body: unknown): { rows: Grant[]; next: string | null } {
  const b = body as { value?: unknown; '@odata.nextLink'?: unknown } | null
  if (!b || typeof b !== 'object' || !Array.isArray(b.value)) throw new SeatParseError()
  const rows: Grant[] = []
  for (const it of b.value as unknown[]) {
    const g = it as { clientId?: unknown; consentType?: unknown; principalId?: unknown } | null
    const clientId = str(g?.clientId, 64)
    if (!clientId || !GUID.test(clientId)) continue
    const all = g?.consentType === 'AllPrincipals'
    const principalId = all ? null : str(g?.principalId, 64)
    if (!all && !principalId) continue
    rows.push({ clientId, all, principalId })
  }
  const next = b['@odata.nextLink']
  return { rows, next: typeof next === 'string' && next !== '' ? next : null }
}

/** 서비스 주체 하나 — 이름은 `displayName`, 없으면 `appId` */
export function parseServicePrincipal(body: unknown): { name: string; owner: string | null } {
  const b = body as { displayName?: unknown; appId?: unknown; appOwnerOrganizationId?: unknown } | null
  if (!b || typeof b !== 'object') throw new SeatParseError()
  const name = str(b.displayName, 200) ?? str(b.appId, 64)
  if (!name) throw new SeatParseError()
  return { name, owner: str(b.appOwnerOrganizationId, 64)?.toLowerCase() ?? null }
}

/** 같은 앱의 부여를 한 줄로 — 관리자 전체 동의가 하나라도 있으면 "전체", 아니면 서로 다른 사용자 수 */
export function groupGrants(rows: readonly Grant[]): Map<string, { allUsers: boolean; userCount: number }> {
  const by = new Map<string, { all: boolean; users: Set<string> }>()
  for (const g of rows) {
    const key = g.clientId.toLowerCase()
    const a = by.get(key) ?? { all: false, users: new Set<string>() }
    if (g.all) a.all = true
    else if (g.principalId) a.users.add(g.principalId.toLowerCase())
    by.set(key, a)
  }
  return new Map([...by].map(([k, v]) => [k, { allUsers: v.all, userCount: v.users.size }]))
}

/** 목록에서 뺄 앱인가 — Microsoft 소유이거나 설치처 자기 테넌트의 앱(13-359 ②) */
export function isOwnApp(owner: string | null, tenantId: string): boolean {
  if (!owner) return false
  const o = owner.toLowerCase()
  return MS_FIRST_PARTY_TENANTS.includes(o) || o === tenantId.toLowerCase()
}

/**
 * 하루 수집 — 토큰 → 위임 권한 부여 목록 끝까지 → 앱마다 서비스 주체 한 번. 하나라도 실패하면 던진다(그날 판정을 건너뛴다).
 * 서비스 주체가 없으면(404 — 그사이 지워짐) 그 앱만 뺀다.
 */
export async function fetchUnlistedApps(f: SeatFetch, c: MicrosoftConn, opts: { maxPages?: number; maxApps?: number } = {}): Promise<FoundApp[]> {
  const token = await msToken(f, c)
  const grants: Grant[] = []
  let url: string | null = `${GRAPH}/oauth2PermissionGrants`
  let page = 0
  while (url) {
    if (page++ >= (opts.maxPages ?? MAX_PAGES)) throw new SeatParseError()
    const { rows, next } = parseGrantsPage(await apiGet(f, token, url))
    grants.push(...rows)
    url = next ? msNextUrl(next) : null
  }
  const grouped = groupGrants(grants)
  if (grouped.size > (opts.maxApps ?? MAX_APPS)) throw new SeatParseError()
  const out: FoundApp[] = []
  for (const [appKey, g] of grouped) {
    let sp: { name: string; owner: string | null }
    try {
      sp = parseServicePrincipal(await apiGet(f, token, `${GRAPH}/servicePrincipals/${encodeURIComponent(appKey)}?$select=id,appId,displayName,appOwnerOrganizationId`))
    } catch (e) {
      if (e instanceof SeatHttpError && e.status === 404) continue
      throw e
    }
    if (isOwnApp(sp.owner, c.tenantId)) continue
    out.push({ appKey, name: sp.name, ...g })
  }
  return out
}

// ── 원장 대조(13-359 ⑤ · 조사 6-3) ────────────────────

/** 비교용 이름 — 기호(™ · ® 등은 NFKC 가 글자로 풀기 전에) · NFKC · 소문자 · 공백 · 문장 부호 · 기호를 뺀다 */
export function normalizeAppName(s: string): string {
  return s.replace(/\p{S}/gu, '').normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '')
}

/** 정규화 이름 → 소프트웨어 id 들 */
export function softwareIndex(rows: readonly { id: string; name: string }[]): Map<string, string[]> {
  const m = new Map<string, string[]>()
  for (const r of rows) {
    const k = normalizeAppName(r.name)
    if (!k) continue
    m.set(k, [...(m.get(k) ?? []), r.id])
  }
  return m
}

/** 자동으로 이을 소프트웨어 — 정규화 이름이 **완전히 같은** 것이 하나일 때만. 부분 일치 · 둘 이상은 잇지 않는다 */
export function autoLinkOf(name: string, index: ReadonlyMap<string, readonly string[]>): string | null {
  const k = normalizeAppName(name)
  const hit = k ? index.get(k) : undefined
  return hit && hit.length === 1 ? hit[0]! : null
}

/** 등록 창 맨 위에 올릴 비슷한 이름 — 정규화 이름이 서로 포함되는 것, 이름순 최대 `max` 개(자동으로 잇지 않는다) */
export function similarSoftware<T extends { id: string; name: string }>(name: string, rows: readonly T[], max = 5): T[] {
  const k = normalizeAppName(name)
  if (k.length < 2) return []
  return rows
    .filter((r) => {
      const n = normalizeAppName(r.name)
      return n.length >= 2 && (n.includes(k) || k.includes(n))
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'))
    .slice(0, max)
}
