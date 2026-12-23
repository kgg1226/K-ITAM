// AWS Backup 보호 자원 목록 한 쪽을 읽는다(03-flows 40 "마지막 백업" · 리뷰 R-291). 외부 라이브러리 없음(절대 규칙 5).
//
// 응답 꼴(ListProtectedResources): { Results: [{ ResourceArn, LastBackupTime(초 단위 Unix 시각, 소수 밀리초) , … }], NextToken? }
// ARN 이나 시각을 읽지 못한 줄은 건너뛰고 건수만 센다 — 본문은 남기지 않는다.

import { CloudParseError } from './parse'

export type CloudBackupItem = { arn: string; lastBackupAt: Date }

const ARN = /^arn:aws[a-z-]*:[a-z0-9-]+:[a-z0-9-]*:\d{0,12}:.{1,1600}$/

export function parseBackupPage(body: unknown): { items: CloudBackupItem[]; bad: number; next: string | null } {
  if (!body || typeof body !== 'object') throw new CloudParseError()
  const b = body as { Results?: unknown; NextToken?: unknown }
  if (b.Results !== undefined && !Array.isArray(b.Results)) throw new CloudParseError()
  const items: CloudBackupItem[] = []
  let bad = 0
  for (const r of (b.Results ?? []) as unknown[]) {
    const x = (r ?? {}) as { ResourceArn?: unknown; LastBackupTime?: unknown }
    const arn = typeof x.ResourceArn === 'string' ? x.ResourceArn.trim() : ''
    const sec = typeof x.LastBackupTime === 'number' ? x.LastBackupTime : NaN
    if (!ARN.test(arn) || !Number.isFinite(sec) || sec <= 0) { bad++; continue }
    items.push({ arn, lastBackupAt: new Date(Math.round(sec * 1000)) })
  }
  const next = typeof b.NextToken === 'string' && b.NextToken ? b.NextToken : null
  return { items, bad, next }
}
