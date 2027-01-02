// 클라우드 자원 목록 응답을 읽고 원장과 대조하는 순수 부분(03-decisions 13-280 · 리뷰 R-233). **DB · 네트워크를 import 하지 않는다**.
// 공급자마다 응답을 같은 모양 `CloudItem` 으로 맞춘다 — 대조는 이 모양만 본다.

import { INTEGRATION_FAIL_WARN_DAYS } from '../integration'

/** 설치처가 고르는 공급자(`.env` `CLOUD_PROVIDER`). 첫 어댑터는 AWS — GCP · Azure 는 같은 꼴로 뒤에 더한다(13-280 ③) */
export const CLOUD_PROVIDERS = ['AWS'] as const
export type CloudProvider = (typeof CLOUD_PROVIDERS)[number]

/** 실패 까닭 코드 — 응답 본문 · 주소 · 자격 · 역할 ARN 은 담지 않는다(절대 규칙 9) */
export const CLOUD_FAIL_REASONS = ['CONFIG', 'AUTH', 'HTTP', 'NETWORK', 'PARSE'] as const
export type CloudFailReason = (typeof CLOUD_FAIL_REASONS)[number]

/** 외부 연동 줄 — 실패가 이 날수를 넘으면 주황(13-280 ④, 13-278 과 같은 값) */
export const CLOUD_FAIL_WARN_DAYS = INTEGRATION_FAIL_WARN_DAYS

/** 자원 하나 — 자원 ID · 전체 식별자 · 종류 · 리전 · 계정 · 태그 */
export type CloudItem = {
  resourceId: string
  arn: string
  resourceType: string
  region: string
  accountId: string
  tags: Record<string, string>
}

/** 응답 모양이 예상과 다르다 — 까닭 코드 `PARSE` */
export class CloudParseError extends Error {
  constructor() { super('클라우드 자원 목록 응답을 읽지 못했다') }
}

/** `CLOUD_PROVIDER` 값 → 공급자. 비었거나 모르는 값이면 null(연동 안 함) */
export function cloudProviderOf(raw: string | undefined | null): CloudProvider | null {
  const v = (raw ?? '').trim().toUpperCase()
  return (CLOUD_PROVIDERS as readonly string[]).includes(v) ? (v as CloudProvider) : null
}

/** 템플릿 속성 `provider`(제공자) 에 적는 값 — 03-flows 23 의 선택지와 같다 */
export const CLOUD_PROVIDER_LABEL: Record<CloudProvider, string> = { AWS: 'AWS' }

/** AWS 리전 이름 꼴 — 설정 값을 주소에 넣기 전에 본다(예 `ap-northeast-2`) */
export const isAwsRegion = (v: string): boolean => /^[a-z]{2}(-[a-z]+)+-\d{1,2}$/.test(v)

/** 역할 ARN 꼴 — `arn:aws:iam::<12자리>:role/<이름>` */
export const isRoleArn = (v: string): boolean => /^arn:aws[a-z-]*:iam::\d{12}:role\/[\w+=,.@/-]{1,512}$/.test(v)

/**
 * ARN → 자원 ID. 자원 칸(여섯째 칸부터)의 마지막 `/` 또는 `:` 뒤 — `instance/i-0a1b2c3d4e5f` → `i-0a1b2c3d4e5f`,
 * `db:orders` → `orders`, S3 `arn:aws:s3:::logs-archive` → `logs-archive`. 읽지 못하면 null(오류 건수)
 */
export function resourceIdOf(arn: unknown): string | null {
  if (typeof arn !== 'string') return null
  const parts = arn.split(':')
  if (parts.length < 6 || parts[0] !== 'arn') return null
  const res = parts.slice(5).join(':')
  const id = res.split(/[/:]/).pop()?.trim() ?? ''
  return id.length > 0 && id.length <= 512 ? id : null
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)

/** Resource Explorer `ListResources` 한 쪽 → 자원 목록 · 읽지 못한 수 · 다음 쪽 열쇠 */
export function parseAwsPage(body: unknown): { items: CloudItem[]; bad: number; next: string | null } {
  if (!body || typeof body !== 'object') throw new CloudParseError()
  const b = body as { Resources?: unknown; NextToken?: unknown }
  if (!Array.isArray(b.Resources)) throw new CloudParseError()
  const items: CloudItem[] = []
  let bad = 0
  for (const r of b.Resources as Record<string, unknown>[]) {
    const arn = str(r?.Arn)
    const resourceId = resourceIdOf(arn)
    if (!arn || !resourceId) { bad++; continue }
    items.push({
      resourceId, arn,
      resourceType: str(r.ResourceType) ?? arn.split(':')[2] ?? '',
      region: str(r.Region) ?? 'global',
      accountId: str(r.OwningAccountId) ?? arn.split(':')[4] ?? '',
      tags: tagsOf(r.Properties),
    })
  }
  return { items, bad, next: str(b.NextToken) }
}

/** Properties 의 `tags` → { 키: 값 }. 키 · 값은 256자까지만 */
function tagsOf(props: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (!Array.isArray(props)) return out
  for (const p of props as { Name?: unknown; Data?: unknown }[]) {
    if (p?.Name !== 'tags' || !Array.isArray(p.Data)) continue
    for (const t of p.Data as { Key?: unknown; Value?: unknown }[]) {
      const k = str(t?.Key)
      if (!k) continue
      out[k.slice(0, 256)] = typeof t.Value === 'string' ? t.Value.slice(0, 256) : ''
    }
  }
  return out
}

/** 원장 쪽 한 줄 — 자원 ID 속성이 있는 폐기하지 않은 자산 */
export type LedgerCloud = { assetId: string; resourceId: string }

export type CloudMatch = {
  /** 원장에 짝이 없는 자원 ID */
  added: string[]
  /** 목록에 자원 ID 가 없는 자산 */
  missing: string[]
  /** 짝이 맞은 자산 수 */
  same: number
  /** 같은 자원 ID 를 둘 이상의 자산이 가진 자산 수 — 짝을 정할 수 없어 오류로 센다 */
  duplicated: number
}

/**
 * 대조(03-flows 31) — 자원 ID 로 맞춰 새로 생김 · 목록에 없음 · 그대로 · 오류. 같은 ID 의 자산이 둘 이상이면 그 자산들은
 * 오류로만 세고 목록에 없음 · 그대로에 넣지 않는다(어느 쪽이 맞는지 앱이 정하지 않는다)
 */
export function matchCloud(items: readonly Pick<CloudItem, 'resourceId'>[], ledger: readonly LedgerCloud[]): CloudMatch {
  const seen = new Set(items.map((i) => i.resourceId))
  const byId = new Map<string, string[]>()
  for (const l of ledger) byId.set(l.resourceId, [...(byId.get(l.resourceId) ?? []), l.assetId])
  const missing: string[] = []
  let same = 0
  let duplicated = 0
  for (const [id, assets] of byId) {
    if (assets.length > 1) { duplicated += assets.length; continue }
    if (seen.has(id)) same++
    else missing.push(assets[0]!)
  }
  const added = [...seen].filter((id) => !byId.has(id))
  return { added, missing, same, duplicated }
}

/** 결과 표 "자원 종류" — 흔한 종류만 우리 말로, 나머지는 공급자 이름 그대로 */
const TYPE_WORD: Record<string, string> = {
  'ec2:instance': '서버', 'rds:db': 'DB', 'rds:cluster': 'DB', 'dynamodb:table': 'DB', 's3:bucket': '저장소',
  'ec2:volume': '디스크', 'lambda:function': '함수', 'elasticloadbalancing:loadbalancer': '로드 밸런서',
}
/**
 * AWS 는 로드 밸런서를 종류마다 `elasticloadbalancing:loadbalancer/app` · `/net` · `/gwy` 로 돌려준다 — 뒤의 종류를 떼고 같은 이름으로
 * 보인다(리뷰 R-404). 화면 용어는 구성도 머리 줄과 같은 "로드 밸런서"
 */
export const cloudTypeWord = (t: string): string => TYPE_WORD[t] ?? TYPE_WORD[t.replace(/^(elasticloadbalancing:loadbalancer)\/[a-z]+$/, '$1')] ?? t

/** 일괄 등록의 자산 이름 — `Name` 태그가 있으면 그것, 없으면 자원 ID(100자까지) */
export const cloudAssetName = (i: Pick<CloudItem, 'resourceId' | 'tags'>): string => (i.tags.Name?.trim() || i.resourceId).slice(0, 100)
