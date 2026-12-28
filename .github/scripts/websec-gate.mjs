// 자동 웹 점검 판정(03-decisions 13-308 ②, review R-261). websec.sh 가 부른다.
//
//   node websec-gate.mjs <ZAP JSON 보고서> <예외 목록 tsv>
//
// - 높은 위험(riskcode 3)이 예외 목록 밖에 하나라도 있으면 실패(종료 코드 1).
// - 예외 줄에 이유가 비어 있으면 실패 — 이유 없는 예외는 점검을 끈 것과 같다.
// - 보고서를 읽지 못하거나 사이트가 하나도 없으면 실패 — 판정하지 못한 입력은 위반이다(07-pitfalls 56).
// - 중간 · 낮은 위험은 막지 않고 건수만 적는다. 연 1회 전체 점검 때 본다(docs/implementation/security-check.md).
// 판정은 judge() 한 곳이다. tests/arch/websec.test.ts 가 가짜 보고서로 테스트한다.
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

/** 예외 목록을 읽는다. # 줄 · 머리 줄 · 빈 줄은 건너뛴다. bad 는 규칙 번호가 숫자가 아니거나 이유가 빈 줄 번호(1부터). */
export function readExceptions(text) {
  const rows = []
  const bad = []
  text.split('\n').forEach((raw, i) => {
    const line = raw.replace(/\r$/, '')
    if (!line.trim() || line.startsWith('#') || line.startsWith('pluginid\t')) return
    const [pluginid = '', url = '', reason = '', added = ''] = line.split('\t')
    if (!/^\d+$/.test(pluginid.trim()) || !reason.trim()) bad.push(i + 1)
    else rows.push({ pluginid: pluginid.trim(), url: url.trim(), reason: reason.trim(), added: added.trim() })
  })
  return { rows, bad }
}

/**
 * 보고서(ZAP JSON) 와 예외 목록 글을 받아 판정한다.
 * @returns {{ ok: boolean, lines: string[], errors: string[] }}
 */
export function judge(report, exceptionsText) {
  const lines = []
  const errors = []
  const sites = report && Array.isArray(report.site) ? report.site : []
  if (sites.length === 0) {
    errors.push('웹 점검 보고서에 점검한 사이트가 없습니다 — 서버가 떠 있었는지 확인하십시오.')
    return { ok: false, lines, errors }
  }
  const { rows: exceptions, bad } = readExceptions(exceptionsText)
  if (bad.length) {
    errors.push(`예외 목록 ${bad.join(', ')}번째 줄: 규칙 번호가 숫자가 아니거나 이유가 비었습니다.`)
    return { ok: false, lines, errors }
  }

  const counts = { 3: 0, 2: 0, 1: 0, 0: 0 }
  const blocked = []
  const used = new Set()
  for (const site of sites) {
    for (const alert of site.alerts ?? []) {
      const risk = Number(alert.riskcode)
      counts[risk] = (counts[risk] ?? 0) + 1
      if (risk < 3) continue
      const urls = (alert.instances ?? []).map((x) => String(x.uri ?? ''))
      const left = urls.filter((u) => {
        const hit = exceptions.find((x) => x.pluginid === String(alert.pluginid) && (!x.url || new RegExp(x.url).test(u)))
        if (hit) used.add(hit)
        return !hit
      })
      // 주소가 하나도 없는 높은 위험은 예외로 덮을 수 없다 — 막는다
      if (left.length || urls.length === 0) blocked.push({ id: alert.pluginid, name: alert.name, urls: left })
    }
  }

  lines.push(`웹 점검 결과 — 경고 종류: 높음 ${counts[3]} · 중간 ${counts[2]} · 낮음 ${counts[1]} · 정보 ${counts[0]}`)
  for (const x of exceptions) {
    if (!used.has(x)) lines.push(`예외 목록의 규칙 ${x.pluginid} 는 이번 점검에 나오지 않았습니다 — 필요 없으면 지우십시오.`)
  }
  if (blocked.length) {
    errors.push('높은 위험이 예외 목록 밖에 있어 실패합니다:')
    for (const b of blocked) errors.push(`- [${b.id}] ${b.name}${b.urls.length ? `\n  ${b.urls.slice(0, 5).join('\n  ')}` : ''}`)
    errors.push('고치거나, 오탐이면 .github/websec/exceptions.tsv 에 이유와 함께 적으십시오.')
    return { ok: false, lines, errors }
  }
  lines.push('통과 — 예외 목록 밖의 높은 위험이 없습니다.')
  return { ok: true, lines, errors }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [reportPath, exceptionsPath] = process.argv.slice(2)
  if (!reportPath || !exceptionsPath) {
    console.error('사용법: node websec-gate.mjs <보고서.json> <exceptions.tsv>')
    process.exit(1)
  }
  let report
  try {
    report = JSON.parse(readFileSync(reportPath, 'utf8'))
  } catch (e) {
    console.error(`웹 점검 보고서를 읽지 못했습니다: ${reportPath} (${e.message})`)
    process.exit(1)
  }
  const r = judge(report, readFileSync(exceptionsPath, 'utf8'))
  for (const l of r.lines) console.log(l)
  for (const l of r.errors) console.error(l)
  process.exit(r.ok ? 0 : 1)
}
