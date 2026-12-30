import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { screenSources } from './source-text'

/**
 * **조회 건수 제한의 용도**(rulebook 03-service "조회 건수 제한", 03-decisions 13-401 · 리뷰 R-353).
 * `take` 로 줄인 조회의 결과로 합계 · 건수를 세면, 자료가 제한 값을 넘는 순간 화면이 안내 없이 틀린 숫자를 보인다.
 * 그래서 `modules/<모듈>/service.ts` · `reads.ts` 와 `core/app` 의 `findMany(...)` 인자에 `take` 가 있으면 그 함수가 아래 목록에
 * 용도와 함께 있어야 한다. 목록에 없는 새 `take` 와 쓰이지 않는 목록 항목은 실패한다.
 *
 * - 용도는 다섯 — 페이지(전체 건수를 `count` 로 따로 센다) · 최근 n건 · 검색 후보 · 내보내기(행 상한을 넘으면 거절) · 일괄 처리.
 * - 중첩된 `take`(예: 자산마다 마지막 반납 이벤트 하나)도 센다 — 그 함수의 용도를 적는다.
 * - "최근 n건" · "검색 후보" 함수의 결과 `.length` 를 바로 읽는 곳이 있으면 실패한다(건수 계산에 쓰지 않는다).
 *   변수에 담은 뒤의 `.length` 는 정적으로 따라가지 않는다 — 리뷰가 본다.
 * 함수 이름은 그 호출을 감싼 가장 바깥의 함수 선언 · `const` 이름이다.
 */

type Purpose = '페이지' | '최근 n건' | '검색 후보' | '내보내기' | '일괄 처리'

const ALLOWED: Record<string, Purpose> = {
  'core/app/access/admin.ts:listGrantPick': '검색 후보',
  'core/app/access/admin.ts:listGroupMemberPick': '검색 후보',
  'core/app/access/admin.ts:listPermissionChanges': '최근 n건',
  'core/app/access/ledger-users.ts:listLedgerUsersForExport': '내보내기',
  'core/app/asset/regrade.ts:regradeInBatches': '일괄 처리',
  'core/app/notify/inbox.ts:bellOf': '최근 n건',
  'core/app/notify/inbox.ts:listInbox': '최근 n건',
  'core/app/notify/index.ts:flushNotifications': '일괄 처리',
  'core/app/record/change-log.ts:listChanges': '최근 n건',
  'core/app/record/change-log.ts:listChangesForExport': '내보내기',
  'core/app/record/change-log.ts:listOwnChanges': '최근 n건',
  'core/app/record/pi-access.ts:listPiAccess': '최근 n건',
  'core/app/settings/features.ts:featureOnSince': '최근 n건',
  'modules/account/service.ts:getRequestBox': '최근 n건',
  'modules/account/service.ts:listAccountsForExport': '내보내기',
  'modules/account/service.ts:listJobDefaultChoices': '검색 후보',
  // `limit` 을 줄 때만(내보내기의 행 상한 + 1). 목록 화면 · 계약 등록의 선택 칸은 전체를 읽는다
  'modules/account/service.ts:listSoftware': '내보내기',
  'modules/account/service.ts:listSoftwareHits': '검색 후보',
  'modules/account/service.ts:runJobDefaultRequests': '일괄 처리',
  // AWS 월 결제 계약이 하나뿐일 때만 자동 연결 후보로 제안한다 — 둘을 읽어 "하나뿐" 을 판정
  'modules/cost/service.ts:listCloudAccountOptions': '검색 후보',
  'modules/cost/service.ts:listPreviousChoices': '검색 후보',
  'modules/cost/service.ts:listVendorNames': '검색 후보',
  'modules/directory/service.ts:listPeopleToPick': '검색 후보',
  'modules/directory/service.ts:listPeoplePage': '페이지',
  'modules/directory/service.ts:listPersonHits': '검색 후보',
  'modules/evidence/service.ts:listExports': '최근 n건',
  'modules/feedback/service.ts:getFeedbackInbox': '최근 n건',
  'modules/integrity/service.ts:listImports': '최근 n건',
  'modules/inventory-audit/service.ts:getLatestAuditForExport': '내보내기',
  'modules/inventory-audit/service.ts:listAuditRounds': '최근 n건',
  'modules/ip-guard/service.ts:listAccessLocations': '최근 n건',
  'modules/ip-guard/service.ts:listBlocks': '최근 n건',
  'modules/ip-guard/service.ts:listLoginLogs': '최근 n건',
  'modules/ip-guard/service.ts:listLoginLogsForExport': '내보내기',
  'modules/lifecycle/reads.ts:findAssetIdByNo': '검색 후보',
  'modules/lifecycle/reads.ts:listAssetsNow': '내보내기',
  'modules/lifecycle/reads.ts:listIncidentEvents': '최근 n건',
  'modules/lifecycle/reads.ts:listNetworkAssets': '검색 후보',
  'modules/lifecycle/reads.ts:listOsAssets': '페이지',
  'modules/lifecycle/reads.ts:listRecentAssetChanges': '최근 n건',
  // 자산마다 마지막 반납 이벤트 하나(중첩) — 자산 건수는 전체 행으로 센다
  'modules/lifecycle/service.ts:countWipeRequired': '최근 n건',
  'modules/lifecycle/service.ts:listAssetHits': '검색 후보',
  'modules/lifecycle/service.ts:listAssetIdsByQuery': '검색 후보',
  'modules/lifecycle/service.ts:listAssetPage': '페이지',
  'modules/lifecycle/service.ts:listAssignableAssets': '검색 후보',
  'modules/lifecycle/service.ts:listClassAssets': '최근 n건',
  'modules/lifecycle/service.ts:listDisposedAssets': '페이지',
  'modules/lifecycle/service.ts:listDrillAssetChoices': '검색 후보',
  'modules/lifecycle/service.ts:listRecoveryPlansNow': '내보내기',
  'modules/lifecycle/service.ts:listSiteWorkVendors': '검색 후보',
  'modules/loss/service.ts:listOpenDrills': '최근 n건',
}

const ROOT = process.cwd()

function files(): string[] {
  const out: string[] = []
  for (const m of readdirSync(join(ROOT, 'modules'))) {
    for (const f of ['service.ts', 'reads.ts']) if (existsSync(join(ROOT, 'modules', m, f))) out.push(`modules/${m}/${f}`)
  }
  const walk = (dir: string) => {
    for (const e of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
      const rel = `${dir}/${e.name}`
      if (e.isDirectory()) walk(rel)
      else if (/\.ts$/.test(e.name) && !/\.test\.ts$/.test(e.name)) out.push(rel)
    }
  }
  walk('core/app')
  return out
}

/** `findMany(...)` 인자 안에 `take` 속성이 있는 호출마다 감싼 가장 바깥 함수 이름 */
export function takeOwners(file: string, text: string): string[] {
  const src = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const out: string[] = []
  const hasTake = (n: ts.Node): boolean =>
    (ts.isPropertyAssignment(n) || ts.isShorthandPropertyAssignment(n)) && n.name.getText(src) === 'take' ? true : ts.forEachChild(n, (c) => (hasTake(c) ? true : undefined)) ?? false
  const owner = (n: ts.Node): string => {
    let name = '(파일 최상위)'
    for (let p: ts.Node | undefined = n.parent; p; p = p.parent) {
      if (ts.isFunctionDeclaration(p) && p.name) name = p.name.text
      else if (ts.isVariableDeclaration(p) && ts.isIdentifier(p.name) && p.initializer && (ts.isArrowFunction(p.initializer) || ts.isFunctionExpression(p.initializer))) name = p.name.text
      else if (ts.isMethodDeclaration(p) && ts.isIdentifier(p.name)) name = p.name.text
    }
    return name
  }
  const visit = (n: ts.Node) => {
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'findMany' && n.arguments.some(hasTake)) {
      out.push(owner(n))
    }
    ts.forEachChild(n, visit)
  }
  visit(src)
  return out
}

describe('조회 건수 제한의 용도(03-service "조회 건수 제한" · 13-401 · R-353)', () => {
  it('읽는 법부터 — 중첩된 take 도 잡고, 감싼 가장 바깥 함수 이름을 쓴다', () => {
    const text = [
      'export async function a() { return db.x.findMany({ where: {}, take: 5 }) }',
      'const b = (w) => db.y.findMany({ where: w, select: { ev: { take: 1 } } })',
      'export async function c() { return db.z.findMany({ where: {} }) }',
      'export async function d() { const f = () => db.z.findMany({ take: n }); return f() }',
    ].join('\n')
    expect(takeOwners('x.ts', text)).toEqual(['a', 'b', 'd'])
  })

  const found = new Map<string, number>()
  for (const f of files()) {
    for (const fn of takeOwners(f, readFileSync(join(ROOT, f), 'utf8'))) found.set(`${f}:${fn}`, (found.get(`${f}:${fn}`) ?? 0) + 1)
  }

  it('take 가 있는 조회는 모두 용도 목록에 있다 — 합계 · 건수에 쓰는 조회는 take 를 쓰지 않는다', () => {
    expect(found.size, '읽은 조회가 없다 — 경로가 바뀌었다').toBeGreaterThan(20)
    expect([...found.keys()].filter((k) => !(k in ALLOWED)).sort()).toEqual([])
  })

  it('목록에만 남은 항목이 없다', () => {
    expect(Object.keys(ALLOWED).filter((k) => !found.has(k)).sort()).toEqual([])
  })

  it('"최근 n건" · "검색 후보" 함수의 결과 건수를 바로 읽지 않는다', () => {
    const partial = Object.entries(ALLOWED).filter(([, p]) => p === '최근 n건' || p === '검색 후보').map(([k]) => k.split(':')[1]!)
    const bad: string[] = []
    for (const { file, text } of screenSources()) {
      for (const fn of partial) {
        // `fn(...)).length` · `fn(...).length` — 괄호 안에 줄바꿈 · 세미콜론이 없는 한 줄 호출만 본다
        if (new RegExp(`\\b${fn}\\([^;\\n]*\\)\\)?\\.length\\b`).test(text)) bad.push(`${file}: ${fn}`)
      }
    }
    expect(bad).toEqual([])
  })
})
