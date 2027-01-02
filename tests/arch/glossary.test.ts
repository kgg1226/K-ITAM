import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { screenSources, stripComments } from './source-text'
// 화면 라벨은 런타임 값으로 읽는다 — 공유 라벨과 모듈 라벨에 흩어져 있다.
import { ROLE_LABEL, common, settingsText } from '@/core/locales/ko'
import { MESSENGER_LABEL } from '@/core/domain/notify/messenger'
import { CHANGE_ENUM_WORDS } from '@/core/domain/change-words'
import { ko as ipGuard } from '@/modules/ip-guard/locales/ko'
import { ko as directory } from '@/modules/directory/locales/ko'
import { ko as account } from '@/modules/account/locales/ko'
import { ko as loss } from '@/modules/loss/locales/ko'
import { ko as cost } from '@/modules/cost/locales/ko'
import { ko as integrity } from '@/modules/integrity/locales/ko'
import { ko as inventoryAudit } from '@/modules/inventory-audit/locales/ko'
import { ko as evidence } from '@/modules/evidence/locales/ko'
import { ko as feedback } from '@/modules/feedback/locales/ko'
import { ko as lifecycle } from '@/modules/lifecycle/locales/ko'
import { readDoc } from './doc-text'

/**
 * 이름은 뜻을 담는다(rulebook 06-glossary, 2026-11-13).
 *
 * 상태값의 정본은 `docs/rulebook/06-glossary.md` 의 "상태값" 표다 — 값마다 화면의 말과 뜻을 적는다.
 * 그 표가 없던 동안 계정 상태 `CLOSED` 의 화면 말은 "해제됨" 이고 단추는 "해제", 결정문은 "해지됨" 이었다.
 * 변경 이력의 동작은 용어 결정이 "생성·편집" 인데 화면은 "추가·수정" 이었다. 어느 검사도 보지 않던 자리다.
 *
 * 글자로는 "이름이 뜻에 맞는가" 를 판정하지 못한다. 대신 **이름·화면의 말·뜻이 한 곳에 적혀 있고,
 * 스키마와 화면이 그 한 곳과 같다**는 것을 본다. 새 값을 더하면 표에 뜻부터 적어야 초록이 된다.
 */

const ROOT = process.cwd()
const DOC = 'docs/rulebook/06-glossary.md'
/** 화면에 나오지 않는 값의 "화면의 말". */
const NOT_SHOWN = '—'

type Row = { axis: string; value: string; label: string; meaning: string }

/**
 * `제목` 줄 아래의 첫 표를 읽는다. 머리 행이 다르면 던진다 — 칸이 바뀐 표를 옛 칸 번호로 읽지 않는다.
 * 다음 제목을 넘어가서 찾지 않는다. 표가 없으면 그 아래의 다른 표를 읽어 "읽었다" 고 하게 된다.
 */
function tableUnder(heading: string, header: string[]): string[][] {
  const lines = readDoc(DOC).split('\n')
  const at = lines.findIndex((l) => l.trim() === heading)
  if (at < 0) throw new Error(`${DOC} 에서 "${heading}" 을 찾지 못했다`)
  const table: string[][] = []
  for (let i = at + 1; i < lines.length && !lines[i]!.startsWith('#'); i++) {
    if (lines[i]!.startsWith('|')) table.push(lines[i]!.split('|').slice(1, -1).map((c) => c.trim()))
    else if (table.length > 0) break
  }
  if (table.length === 0) throw new Error(`${DOC} 의 "${heading}" 아래에 표가 없다`)
  if (table[0]!.join('|') !== header.join('|')) {
    throw new Error(`"${heading}" 표의 머리 행이 바뀌었다(${table[0]!.join(' | ')}) — 이 가드의 칸 번호를 함께 고친다`)
  }
  return table.slice(2)
}

function glossary(): Row[] {
  return tableUnder('## 상태값', ['축', '값', '화면의 말', '뜻']).map(([axis, value, label, meaning]) => {
    const a = /^`(\w+)`$/.exec(axis ?? '')
    const v = /^`([A-Z][A-Z0-9_]*)`$/.exec(value ?? '')
    if (!a || !v) throw new Error(`"상태값" 표의 줄을 읽지 못했다: ${axis} | ${value}`)
    return { axis: a[1]!, value: v[1]!, label: label ?? '', meaning: meaning ?? '' }
  })
}

/** 스키마 원본(.prisma)의 enum. 생성물을 보지 않는다(07-pitfalls 43). */
function schemaEnums(): Record<string, string[]> {
  const dir = join(ROOT, 'prisma/schema')
  const out: Record<string, string[]> = {}
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.prisma')) continue
    for (const m of readFileSync(join(dir, f), 'utf8').matchAll(/^enum\s+(\w+)\s*\{([\s\S]*?)^\}/gm)) {
      out[m[1]!] = m[2]!.split('\n').map((l) => l.replace(/\/\/.*$/, '').trim()).filter((l) => /^[A-Z]/.test(l))
    }
  }
  return out
}

/**
 * 축마다 화면 라벨이 있는 곳. 없는 축은 표의 "화면의 말" 이 전부 `—` 여야 한다.
 * 새 축에 화면 라벨을 만들면 여기에 한 줄 더한다 — 빠뜨리면 아래 "라벨이 있는 곳을 모른다" 가 빨개진다.
 */
const SCREEN: Record<string, Record<string, string>> = {
  OpStatus: common.opStatus,
  IncidentStatus: common.incidentStatus,
  // 보안 사고 종류(리뷰 R-240)
  IncidentKind: common.incidentKind,
  AccountStatus: common.accountStatus,
  AccountRequestKind: common.accountRequestKind,
  AccountRequestStatus: common.accountRequestStatus,
  AccountRequestSource: common.accountRequestSource,
  SoftwareType: common.softwareType,
  // 도입 보안 검토 결론(리뷰 R-239)
  SoftwareReviewResult: account.swReviewResult,
  // 외부 계약 보안 조항 결과(리뷰 R-275)
  ContractSecurityResult: cost.securityResult,
  // 운영 배포 기록(리뷰 R-258) — 화면은 변경 이력(펼친 행 · 내보내기)뿐이라 core 의 변경 이력 말이 라벨이다
  DeployResult: CHANGE_ENUM_WORDS.DeployResult!,
  DeployStage: CHANGE_ENUM_WORDS.DeployStage!,
  // 실사 회차의 상태 — 변경 이력의 펼친 표에만 보인다(13-413 ② · 리뷰 R-367)
  AuditRoundStatus: CHANGE_ENUM_WORDS.AuditRoundStatus!,
  // 서버 OS 적용 결과(리뷰 R-264) — 정기 점검 완료 창의 자동 줄
  OsUpdateResult: common.checks.osUpdate.result,
  ContractCycle: common.contractCycle,
  EolVerdict: common.eolVerdict,
  ChangeAction: common.changeAction,
  PersonStatus: common.personStatus,
  // 고용 형태(리뷰 R-254) — 임직원 상세 · 정보 수정의 선택 칸
  PersonEmployment: directory.employment,
  LoginResult: ipGuard.logResult,
  LogReviewResult: ipGuard.logReviewResult,
  // 정기 점검 자동 완료의 출처(13-385 · 리뷰 R-317) — 화면은 세 출처 모두 회색 태그 "자동" 하나, 출처는 title 로 가른다
  PeriodicCheckVia: Object.fromEntries(Object.keys(common.checks.auto.title).map((k) => [k, common.checks.auto.tag])),
  // 개인정보 접속기록(리뷰 R-243) — 탭의 행위 칸 · 내보내기 사유 선택 칸
  PiAccessKind: common.piAccess.kind,
  PiExportReason: common.piAccess.reason,
  // 메신저 선택 칸(리뷰 R-234) — 제품 이름은 그대로, 사용 안 함만 말
  Messenger: { ...MESSENGER_LABEL, NONE: settingsText.messengerNone },
  // 원격 접속 기록의 출처(리뷰 R-235)
  RemoteAccessSource: ipGuard.access.source,
  // 정기 점검 탭의 업무 이름(리뷰 R-188) — 로그 점검은 log_review 라 이 축에 없다
  PeriodicCheckTask: Object.fromEntries(Object.entries(common.checks.task).filter(([k]) => k !== 'LOG_REVIEW')),
  MediaReviewCycle: common.mediaCycle,
  // 접속 위치 기록(리뷰 R-195)
  AccessLocationStatus: ipGuard.access.status,
  AccessReviewResult: ipGuard.access.reviewed,
  AccessNoticeMethod: ipGuard.access.method,
  ImportStatus: integrity.importStatus,
  ConflictMatch: integrity.importMatch,
  AuditItemStatus: inventoryAudit.auditStatus,
  ExportOrigin: evidence.exportOrigin,
  CiaSource: lifecycle.ciaSource,
  // 보안 교육 · 서약 자동 수집(리뷰 R-244) — 외부 연동 줄의 이름 · 제품
  TrainingSyncKind: directory.syncLabel,
  TrainingSyncProvider: directory.syncProvider,
  // 업무 도구 시트 자동 반영(리뷰 R-293)
  SeatProvider: account.seatProvider,
  SeatUnmatchedReason: account.seatReason,
  // 임직원 자동 반영(리뷰 R-300) — 임직원 목록 "확인 필요" 이유 태그
  PeopleSyncCheckReason: directory.peopleSync.reason,
  CarryOutReason: lifecycle.carryReason,
  SiteWorkKind: lifecycle.siteWorkKind,
  // 보안 위반 조치(리뷰 R-277) — 조치 필요 탭의 종류 태그 · 조치 기록 창 세그먼트
  ViolationKind: loss.violationKind,
  ViolationAction: loss.violationAction,
  // 사고 대응 모의훈련 판정(리뷰 R-289) — 훈련 기록의 확정 · 종결
  IncidentDrillResult: loss.drill.result,
  // 핵심 자산 복구 계획(리뷰 R-256) — 복구 계획 수정 창의 선택 칸
  RecoveryTime: lifecycle.recoveryTime,
  RecoveryPoint: lifecycle.recoveryPoint,
  Role: ROLE_LABEL,
  FeedbackKind: feedback.kind,
  FeedbackStatus: feedback.status,
}

/**
 * Prisma enum 이 아닌 축 — 값의 정본이 코드에 있다. `Role` 은 `user.role` 문자열 칸이고 값은 `core/domain/auth/ctx.ts` 의
 * `Role` 타입이다(`ROLE_LABEL` 이 그 타입의 Record 라 값이 빠지면 타입 검사가 막는다). 변경 이력의 열거값(03-decisions 13-27)이 이 축을 쓴다.
 */
const CODE_AXES: Record<string, string[]> = { Role: Object.keys(ROLE_LABEL) }

describe('용어집의 상태값 표 — 이름·화면의 말·뜻이 한 곳에 있고, 스키마와 화면이 그것과 같다', () => {
  const rows = glossary()
  const enums = schemaEnums()
  const axes = [...new Set(rows.map((r) => r.axis))]

  it('가드가 빈 것을 보고 있지 않다', () => {
    expect(rows.length, '"상태값" 표를 못 읽었다').toBeGreaterThan(40)
    expect(Object.keys(enums).length, '스키마에서 enum 을 못 읽었다').toBeGreaterThan(10)
    expect(Object.keys(SCREEN).length).toBeGreaterThan(10)
  })

  it('스키마의 enum 과 값이 표와 빠짐없이 같다 — 뜻을 적지 않은 값이 없다', () => {
    const bad: string[] = []
    for (const [name, values] of Object.entries(enums)) {
      const inDoc = rows.filter((r) => r.axis === name).map((r) => r.value)
      if (inDoc.length === 0) { bad.push(`${name}: 스키마에는 있는데 표에 없다`); continue }
      for (const v of values) if (!inDoc.includes(v)) bad.push(`${name}.${v}: 스키마에는 있는데 표에 없다 — 화면의 말과 뜻을 먼저 적는다`)
      for (const v of inDoc) if (!values.includes(v)) bad.push(`${name}.${v}: 표에는 있는데 스키마에 없다`)
    }
    for (const [name, values] of Object.entries(CODE_AXES)) {
      const inDoc = rows.filter((r) => r.axis === name).map((r) => r.value)
      for (const v of values) if (!inDoc.includes(v)) bad.push(`${name}.${v}: 코드에는 있는데 표에 없다`)
      for (const v of inDoc) if (!values.includes(v)) bad.push(`${name}.${v}: 표에는 있는데 코드에 없다`)
    }
    for (const a of axes) if (!(a in enums) && !(a in CODE_AXES)) bad.push(`${a}: 표에는 있는데 스키마에 그런 enum 이 없다`)
    const dup = rows.map((r) => `${r.axis}.${r.value}`).filter((k, i, all) => all.indexOf(k) !== i)
    expect([...bad, ...dup.map((k) => `${k}: 표에 두 번 있다`)]).toEqual([])
  })

  it('값마다 뜻이 적혀 있다', () => {
    // 뜻이 비면 이름만 남는다. 이름이 뜻을 담는지 볼 기준이 없어진다.
    const empty = rows.filter((r) => r.meaning.length < 2).map((r) => `${r.axis}.${r.value}`)
    expect(empty, '뜻이 비었다').toEqual([])
    const noLabel = rows.filter((r) => r.label === '').map((r) => `${r.axis}.${r.value}`)
    expect(noLabel, `화면의 말이 비었다 — 화면에 나오지 않으면 ${NOT_SHOWN} 를 적는다`).toEqual([])
  })

  it('화면의 말이 표와 같다 — 화면만 다른 말을 쓰지 않는다', () => {
    const bad: string[] = []
    for (const r of rows) {
      const map = SCREEN[r.axis]
      const shown = map?.[r.value] ?? ''
      if (r.label === NOT_SHOWN) {
        if (shown !== '') bad.push(`${r.axis}.${r.value}: 표는 "화면에 나오지 않음", 화면은 "${shown}"`)
      } else if (!map) {
        bad.push(`${r.axis}.${r.value}: 표의 화면 말은 "${r.label}" 인데 라벨이 있는 곳을 모른다 — 이 가드의 SCREEN 에 더한다`)
      } else if (shown !== r.label) {
        bad.push(`${r.axis}.${r.value}: 표는 "${r.label}", 화면은 "${shown || '(없음)'}"`)
      }
    }
    expect(bad).toEqual([])
  })

  it('화면 라벨에 표에 없는 상태값이 없다', () => {
    // 라벨 묶음에만 있고 enum 에 없는 열쇠 — 지운 값의 라벨이 남았거나 오타다.
    // `EolVerdict` 의 NONE 은 판정이 없을 때의 말이라 enum 에 없다. 그것만 둔다.
    const LABEL_ONLY: Record<string, string[]> = { EolVerdict: ['NONE'] }
    const bad: string[] = []
    for (const [axis, map] of Object.entries(SCREEN)) {
      const known = rows.filter((r) => r.axis === axis).map((r) => r.value)
      if (known.length === 0) { bad.push(`${axis}: 가드의 SCREEN 에는 있는데 표에 없다`); continue }
      for (const k of Object.keys(map)) {
        if (!known.includes(k) && !(LABEL_ONLY[axis] ?? []).includes(k)) bad.push(`${axis}.${k}: 화면 라벨에는 있는데 표에 없다`)
      }
    }
    expect(bad).toEqual([])
  })
})

/**
 * 쓰지 않는 말(리뷰 13 R-18, 2026-11-14).
 *
 * 위의 검사는 상태 라벨 14축만 본다. 대시보드 카드·메뉴·안내 띠·오류 문구는 보지 않는다.
 * 그래서 "초기화 대기" · "접속 기록" · "최고관리자" 를 화면 세 곳에 되돌려 놓아도 106건이 전부 초록이었다.
 * 물러난 말은 다섯 다 상태 라벨 밖의 글자에서 고쳐졌으니, 지켜야 할 자리가 바로 그곳이다.
 *
 * 용어집의 "쓰지 않는 말" 표를 읽어, 화면에 나가는 글자에서 그 말을 찾으면 실패한다.
 * - 보는 곳은 `app/` · `core/` · `modules/` 의 `.ts` · `.tsx` 다. 라벨 파일과 화면만이 아니다 —
 *   메뉴는 `slot.ts` 에, 오류 문구는 `service.ts` 에, 내보내기 파일의 열 머리는 `rules.ts` 에 있다
 *   (라벨·화면·app 밖에서 한국어 문자열을 가진 파일이 102개였다).
 * - 주석과 테스트는 보지 않는다. 주석은 지우고 읽는다.
 * - 글자만으로 가를 수 없는 말은 표에 넣지 않는다("표에 넣지 않은 말"). 넣으면 맞는 글자가 실패한다.
 */

/** `instead` 는 대신 쓰는 말들. 대신 쓸 말이 하나로 정해지지 않은 줄은 비어 있고 `howTo` 에 쓰는 방법이 있다. */
type Retired = { word: string; instead: string[]; howTo: string | null; since: string }

function retiredWords(): Retired[] {
  return tableUnder('## 쓰지 않는 말', ['물러난 말', '대신 쓰는 말', '물러난 날']).map(([word, instead, since]) => {
    const how = /^\((.+)\)$/.exec(instead ?? '')
    return {
      word: word ?? '',
      // 대신 쓰는 말이 둘이면 ` · ` 로 가른다. 괄호는 말이 아니라 쓰는 방법이다.
      instead: how ? [] : (instead ?? '').split(' · ').map((w) => w.trim()),
      howTo: how ? how[1]! : null,
      since: since ?? '',
    }
  })
}

/** "표에 넣지 않은 말" — 글자만으로 가를 수 없어 가드가 찾지 않는 말과 그 까닭. */
function leftOut(): { words: string[]; why: string }[] {
  return tableUnder('### 표에 넣지 않은 말', ['말', '물러난 쓰임', '넣지 않은 까닭', '대신 지키는 것']).map(
    ([word, , why]) => ({ words: (word ?? '').split(' · ').map((w) => w.trim()), why: why ?? '' }),
  )
}

/**
 * 표의 말을 찾는 식. 표에 든 빈칸은 있든 없든 같은 말로 본다 — 줄바꿈도 빈칸이다(JSX 글자는 줄을 넘겨도 한 칸으로 나간다).
 * 빈칸 없이 적은 말은 그 글자 그대로만 찾는다.
 */
/** 물러난 말을 품은 **새로 정한 이름** — 그 앞말이 붙은 꼴은 잡지 않는다(06-glossary "표를 읽는 법"). "원격 접속 기록"(리뷰 R-235) */
const NAMED: Record<string, string> = { '접속 기록': '(?:원격|개인정보)' }

function finder(word: string): RegExp {
  const parts = word.split(/\s+/).map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const before = NAMED[word]
  return new RegExp((before ? `(?<!${before}\\s*)` : '') + parts.join('\\s*'), 'g')
}


describe('용어집의 "쓰지 않는 말" — 물러난 말이 화면에 나가는 글자로 돌아오지 않는다', () => {
  const retired = retiredWords()
  const out = leftOut()
  const sources = screenSources()
  const count = (re: RegExp) => sources.reduce((n, s) => n + [...s.text.matchAll(re)].length, 0)

  it('표를 읽었다 — 비어 있지 않고 줄마다 칸이 다 찼다', () => {
    // 표를 못 읽거나 비면 찾을 말이 없어 "물러난 말 없음" 으로 초록이 된다(07-pitfalls 56).
    expect(retired.length, '"쓰지 않는 말" 표가 비었다').toBeGreaterThan(0)
    const bad: string[] = []
    for (const r of retired) {
      if (!/[가-힣]/.test(r.word) || /["'`|]/.test(r.word)) bad.push(`물러난 말을 읽지 못했다: [${r.word}] — 따옴표 없이 말만 적는다`)
      if (r.howTo === null && r.instead.some((w) => w === '')) bad.push(`${r.word}: 대신 쓰는 말이 비었다`)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(r.since)) bad.push(`${r.word}: 물러난 날을 읽지 못했다(${r.since})`)
    }
    const dup = retired.map((r) => r.word).filter((w, i, all) => all.indexOf(w) !== i)
    expect([...bad, ...dup.map((w) => `${w}: 표에 두 번 있다`)]).toEqual([])
    expect(out.length, '"표에 넣지 않은 말" 표가 비었다').toBeGreaterThan(0)
    expect(out.filter((o) => o.why.length < 2).map((o) => o.words.join(' · ')), '넣지 않은 까닭이 비었다').toEqual([])
  })

  it('가드가 빈 것을 보고 있지 않다 — 화면에 나가는 글자를 실제로 읽는다', () => {
    expect(sources.length, '읽은 파일이 너무 적다').toBeGreaterThan(200)
    // 대신 쓰는 말이 읽은 글자에 있어야 한다. 없으면 가드가 그 말이 사는 곳을 못 읽고 있거나,
    // 표가 화면이 쓰지 않는 말을 "대신 쓰는 말" 로 적은 것이다.
    const unseen = retired.flatMap((r) => r.instead).filter((w) => count(finder(w)) === 0)
    expect(unseen, '대신 쓰는 말이 화면 글자에 한 번도 없다').toEqual([])
  })

  it('주석 지우개가 주석만 지운다 — 문자열·정규식·JSX 글자는 남긴다', () => {
    // 글자를 통째로 지우면 "물러난 말 없음" 으로 초록이 되고, 주석을 남기면 주석 때문에 빨개진다.
    const sample = [
      "const a = '보유자' // 최고관리자",
      '/* 접속 기록',
      ' 둘째 줄 */ const b = "http://x" + `초기화 대기 ${a} 끝`',
      '/** 문서 주석 해지됨 */',
      "const r: [RegExp, string][] = [[/Edg\\//, 'Edge 변경이력']]",
      'const el = <p title="월 비용">it\'s https://x 오류가 발생했습니다 {/* JSX 주석 */}</p>',
    ]
    const lines = stripComments('sample.tsx', sample.join('\n')).split('\n')
    expect(lines).toHaveLength(sample.length)
    expect(lines[0]).toContain("'보유자'")
    expect(lines[2]).toContain('"http://x"')
    expect(lines[2]).toContain('초기화 대기')
    expect(lines[2]).toContain('끝')
    expect(lines[4]).toContain("'Edge 변경이력'")
    expect(lines[5]).toContain('"월 비용"')
    expect(lines[5]).toContain("it's https://x 오류가 발생했습니다")
    expect(lines.join('\n')).not.toMatch(/최고관리자|접속 기록|둘째 줄|문서 주석|해지됨|JSX 주석/)
  })

  it('표의 말이 글자만으로 갈린다 — 대신 쓰는 말이나 넣지 않은 말과 겹치지 않는다', () => {
    const bad: string[] = []
    for (const r of retired) {
      const re = finder(r.word)
      for (const other of retired) {
        for (const w of other.instead) {
          if (w.search(re) >= 0) bad.push(`"${r.word}" 가 대신 쓰는 말 "${w}" 안에 있다 — 글자로 가를 수 없다. 표에서 빼고 "표에 넣지 않은 말" 에 까닭을 적는다`)
        }
      }
      if (out.some((o) => o.words.includes(r.word))) bad.push(`"${r.word}" 가 두 표에 다 있다`)
    }
    expect(bad).toEqual([])
  })

  it('물러난 말이 화면에 나가는 글자에 없다', () => {
    const bad: string[] = []
    for (const r of retired) {
      const re = finder(r.word)
      const to = r.howTo ?? `대신 쓰는 말: "${r.instead.join('" · "')}"`
      for (const s of sources) {
        // 파일 전체에서 찾는다. 줄마다 찾으면 줄을 넘긴 "접속⏎기록" 을 놓친다.
        for (const m of s.text.matchAll(re)) {
          const line = s.text.slice(0, m.index).split('\n').length
          bad.push(`${s.file}:${line} — 쓰지 않는 말: "${r.word}" · ${to} (${DOC} "쓰지 않는 말")`)
        }
      }
    }
    expect(bad).toEqual([])
  })

  it('화면 표기 단어집의 "쓰지 않는 말" 칸이 두 표 가운데 하나에 있다(리뷰 R-44)', () => {
    // 단어집에만 적으면 지키는 것이 없다 — 글자로 가를 수 있으면 "쓰지 않는 말", 없으면 "표에 넣지 않은 말" 에 까닭과 함께.
    const cells = tableUnder('## 화면 표기 단어집 (2026-12-01, 03-decisions 13-61 · 13-70, 리뷰 R-44)', ['화면의 말', '뜻', '쓰는 곳', '쓰지 않는 말'])
      .map((row) => (row[3] ?? '').trim())
    expect(cells.length, '"화면 표기 단어집" 표를 못 읽었다').toBeGreaterThan(5)
    // 괄호만 적은 칸은 말이 아니라 쓰는 방법이다. 말 뒤의 괄호는 쓰는 조건이라 뺀다
    const words = cells.filter((c) => !/^\(.*\)$/.test(c))
      .flatMap((c) => c.replace(/\([^()]*\)/g, '').split(' · ').map((w) => w.trim()).filter(Boolean))
    expect(words.length, '단어집의 "쓰지 않는 말" 을 못 읽었다 — 이 검사의 식이 틀렸다').toBeGreaterThanOrEqual(10)
    const known = [...retired.map((r) => r.word), ...out.flatMap((o) => o.words)]
    expect(words.filter((w) => !known.includes(w)), '단어집은 쓰지 않는다고 했는데 두 표에 없다').toEqual([])
  })

  it('용어집 본문이 "쓰지 않는다" 고 적은 말이 두 표 가운데 하나에 있다', () => {
    // 본문에만 적으면 지키는 것이 없다. "보유자"(36행) · "최고관리자"(57행)가 그렇게 흩어져 있었다.
    const text = readDoc(DOC)
    const from = text.indexOf('\n## 쓰지 않는 말')
    const to = text.indexOf('\n## ', from + 1)
    const prose = (text.slice(0, from) + text.slice(to)).split('\n').filter((l) => !l.startsWith('|')).join('\n')
    const said = [...prose.matchAll(/"([^"\n]+)"[^"\n.|]{0,24}(?:쓰지|부르지) 않는다/g)].map((m) => m[1]!)
    expect(said.length, '본문에서 "쓰지 않는다" 문장을 못 찾았다 — 이 검사의 식이 틀렸다').toBeGreaterThanOrEqual(4)
    const known = [...retired.map((r) => r.word), ...out.flatMap((o) => o.words)]
    expect(said.filter((w) => !known.includes(w)), '본문은 쓰지 않는다고 했는데 표에 없다').toEqual([])
  })
})

/**
 * 끝나는 날 이름(03-decisions 13-97 · 리뷰 R-52) — 용어집 "표에 넣지 않은 말" 의 "보증 만료 · 보증 만료일 · 내용연수 만료일" · "지원 종료" 를 지킨다.
 *
 * 자산의 끝나는 날 셋(무상 수리 · 보안 지원 · 내용연수)이 맨 "보증 만료" · 맨 "지원 종료" 로 불리면 무엇이 끝나는지 드러나지 않는다 —
 * 시연 상대가 "보증기간 만료" 를 EOS 로 읽을 뻔했다. 그런데 이 말들은 위 "쓰지 않는 말" 표로 막을 수 없다.
 * - "지원 종료" 는 지금 이름 "보안 지원 종료" 안에 들어 있다(변경 이력의 "기기 지원 종료" 는 13-447 · R-417 에서 "모델별 설치 가능한 최신 OS" 로 변경).
 * - "보증 만료일" · "내용연수 만료일" 은 예전 CSV 머리라 가져오기가 알아봐야 한다 — 머리 표와 예약 라벨에 글자가 남는다.
 * 그래서 자리를 좁혀서 본다.
 */
describe('끝나는 날 이름 — 무엇이 끝나는지 이름에 붙인다(13-97 · R-52)', () => {
  const sources = screenSources()
  /** 예전 이름 글자가 남아도 되는 곳 — 가져오기 머리 표(예전 머리 → 지금 머리)와 속성 예약 라벨 */
  const OLD_NAME_FILES = ['modules/integrity/rules.ts', 'modules/classification/rules.ts']
  const hits = (re: RegExp) => sources.flatMap((s) =>
    [...s.text.matchAll(re)].map((m) => ({ file: s.file, line: s.text.slice(0, m.index).split('\n').length, word: m[0] })))

  it('가드가 빈 것을 보고 있지 않다 — 지금 이름 셋이 화면 글자에 있고, 예전 머리는 두 곳에 있다', () => {
    // "보안 지원 종료(EOS)" 는 자산 상세 "끝나는 날" 줄의 이름이었다 — 라이프사이클 축(13-252 · 리뷰 R-190)의 ◆ 는 "보안 지원 종료" 다
    for (const now of ['무상 수리(보증) 만료', '무상 수리 만료', '보안 지원 종료', '내용연수 만료', '끝나는 날']) {
      expect(hits(finder(now)).length, `"${now}" 가 화면 글자에 없다`).toBeGreaterThan(0)
    }
    const old = hits(/보증\s*만료일|내용연수\s*만료일/g).map((h) => h.file)
    for (const f of OLD_NAME_FILES) expect(old, `${f} 에 예전 머리가 없다 — 예전 CSV 를 알아보지 못한다`).toContain(f)
  })

  it('화면 글자에 맨 "보증 만료" 가 없다 — "보증 만료일" 은 가져오기 머리 표 · 예약 라벨에만 있다', () => {
    const bad = hits(/보증\s*만료(일)?/g)
      .filter((h) => !(h.word.endsWith('일') && OLD_NAME_FILES.includes(h.file)))
      .map((h) => `${h.file}:${h.line} — "${h.word}" · 대신 쓰는 말: "무상 수리(보증) 만료" · 좁은 자리는 "무상 수리 만료" (${DOC} "화면 표기 단어집")`)
    expect(bad).toEqual([])
  })

  it('"내용연수 만료일" 은 가져오기 머리 표 · 예약 라벨에만 있다', () => {
    const bad = hits(/내용연수\s*만료일/g)
      .filter((h) => !OLD_NAME_FILES.includes(h.file))
      .map((h) => `${h.file}:${h.line} — "${h.word}" · 대신 쓰는 말: "내용연수 만료"`)
    expect(bad).toEqual([])
  })

  it('화면 글자의 "지원 종료" 앞에는 항상 "보안 " 이 붙는다', () => {
    const bad = sources.flatMap((s) => [...s.text.matchAll(/지원\s*종료/g)]
      .filter((m) => !/보안\s*$/.test(s.text.slice(Math.max(0, m.index! - 8), m.index)))
      .map((m) => `${s.file}:${s.text.slice(0, m.index).split('\n').length} — 맨 "지원 종료" · 대신 쓰는 말: "보안 지원 종료"`))
    expect(bad).toEqual([])
  })
})
