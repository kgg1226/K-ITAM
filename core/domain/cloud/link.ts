// 기존 클라우드 자산 연결 후보(03-flows 31 "연결 후보" · 03-decisions 13-313 · 리뷰 R-265).
//
// 대조 결과의 새로 생김 자원마다, 자원 ID 가 빈 기존 클라우드 자산 중 이름이 자원의 `Name` 태그와 같고 리전 · 계정 ID · 제공자가
// 비었거나 자원 값과 같은 것을 찾는다. 하나면 연결 후보, 둘 이상이면 "이름 같은 자산 n건". 한 자산이 두 자원 이상의 후보가 되면
// 그 자원들 모두 후보를 보이지 않는다(잘못 잇기 방지). 자동으로 잇지 않는다 — 운영자가 확인 창에서 [연결] 을 누른다.

/** 새로 생김 자원 한 줄 — 이름은 `Name` 태그(없으면 빈 글자: 후보를 찾지 않는다) */
export type LinkResource = { resourceId: string; name: string; region: string; accountId: string }

/** 자원 ID 가 빈 기존 클라우드 자산 — 속성 값은 비었으면 빈 글자 */
export type LinkAsset = { assetId: string; name: string; region: string; account: string; provider: string }

export type LinkCandidate =
  /** 연결 후보 하나 */
  | { kind: 'one'; assetId: string }
  /** 이름 같은 자산이 둘 이상 — 후보를 보이지 않고 수만 */
  | { kind: 'many'; count: number }

/** 비교용 — 앞뒤 공백만 뗀다(대소문자는 구별한다: 자원 이름은 대소문자가 다른 별개 이름일 수 있다) */
const clean = (s: string): string => s.trim()

/** 원장 값이 비었거나 자원 값과 같다 */
const fits = (ledger: string, resource: string): boolean => clean(ledger) === '' || clean(ledger) === clean(resource)

/**
 * 자원 하나와 자산 하나가 짝이 될 수 있는가 — 이름이 같고(빈 이름은 짝 없음) 리전 · 계정 ID 가 어긋나지 않으며 제공자가 비었거나
 * 지금 공급자(`providerLabel`, 예 "AWS")다. 확인 창의 저장도 같은 판정을 다시 쓴다
 */
export function linkFits(r: LinkResource, a: LinkAsset, providerLabel: string): boolean {
  const name = clean(r.name)
  if (!name || clean(a.name) !== name) return false
  return fits(a.region, r.region) && fits(a.account, r.accountId) && fits(a.provider, providerLabel)
}

/** 뺀 짝의 열쇠 — "다른 자원" 을 누른 (자원 ID, 자산) */
export const dismissKey = (resourceId: string, assetId: string): string => `${resourceId}\u0000${assetId}`

/**
 * 자원마다 후보를 정한다. 뺀 짝(`dismissed`, `dismissKey` 꼴)은 셈에서 뺀다. 결과에 없는 자원은 후보가 없다.
 * 한 자산이 두 자원 이상에서 유일한 후보가 되면 그 자원들은 모두 결과에서 뺀다
 */
export function linkCandidates(
  resources: readonly LinkResource[], assets: readonly LinkAsset[], providerLabel: string, dismissed: ReadonlySet<string> = new Set(),
): Map<string, LinkCandidate> {
  const byName = new Map<string, LinkAsset[]>()
  for (const a of assets) {
    const n = clean(a.name)
    if (!n) continue
    const list = byName.get(n)
    if (list) list.push(a)
    else byName.set(n, [a])
  }

  const out = new Map<string, LinkCandidate>()
  const claims = new Map<string, string[]>()
  for (const r of resources) {
    const fit = (byName.get(clean(r.name)) ?? [])
      .filter((a) => linkFits(r, a, providerLabel) && !dismissed.has(dismissKey(r.resourceId, a.assetId)))
    if (fit.length === 0) continue
    if (fit.length > 1) { out.set(r.resourceId, { kind: 'many', count: fit.length }); continue }
    const assetId = fit[0]!.assetId
    out.set(r.resourceId, { kind: 'one', assetId })
    claims.set(assetId, [...(claims.get(assetId) ?? []), r.resourceId])
  }
  for (const ids of claims.values()) if (ids.length > 1) for (const id of ids) out.delete(id)
  return out
}
