/**
 * 운영 배포 기록의 순수 규칙(02-data-model "deploy_record", 05-operations "배포 기록과 성공 알림", 03-decisions 13-304 · 리뷰 R-258).
 * 서버 명령의 인자 읽기 · 변경 이력 대상 글 · 화면 한 줄의 값을 한곳에 둔다. 외부 라이브러리를 쓰지 않는다(절대 규칙 5).
 */

export const DEPLOY_RESULTS = ['OK', 'FAIL'] as const
export type DeployResult = (typeof DEPLOY_RESULTS)[number]
export const DEPLOY_STAGES = ['ROLES', 'MIGRATE', 'HEALTH', 'NGINX'] as const
export type DeployStage = (typeof DEPLOY_STAGES)[number]

/** 커밋 — 이미지 태그. 소문자 16진수 7 ~ 40자(CI 는 40자 전체) */
const COMMIT = /^[0-9a-f]{7,40}$/
/** PR 번호 — 양의 정수, 앞의 0 없이 */
const PR = /^[1-9][0-9]{0,8}$/

export type DeployInput = {
  commit: string
  pr: number | null
  result: DeployResult
  restored: boolean
  stage: DeployStage | null
}

/**
 * 서버 명령의 인자(`--result OK --commit <커밋> [--pr n] [--restored] [--stage NGINX]`)를 읽는다. 틀리면 이유 한 줄.
 * 규칙 — 성공이면 복귀 · 실패 단계가 없다. 복귀는 실패이고 단계가 `NGINX`(요청을 넘긴 뒤 되돌림)일 때만이다.
 */
export function parseDeployArgs(argv: readonly string[]): DeployInput | { error: string } {
  const v: Record<string, string | true> = {}
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!
    if (a === '--restored') { v.restored = true; continue }
    if (!['--result', '--commit', '--pr', '--stage'].includes(a)) return { error: `모르는 인자입니다: ${a}` }
    const next = argv[i + 1]
    if (next === undefined || next.startsWith('--')) return { error: `${a} 의 값이 없습니다` }
    v[a.slice(2)] = next
    i++
  }
  const result = typeof v.result === 'string' ? v.result.toUpperCase() : ''
  if (!(DEPLOY_RESULTS as readonly string[]).includes(result)) return { error: '--result 는 OK 또는 FAIL 입니다' }
  const commit = typeof v.commit === 'string' ? v.commit.toLowerCase() : ''
  if (!COMMIT.test(commit)) return { error: '--commit 은 16진수 7 ~ 40자입니다' }
  const prText = typeof v.pr === 'string' ? v.pr : ''
  if (prText !== '' && !PR.test(prText)) return { error: '--pr 은 양의 정수입니다' }
  const stageText = typeof v.stage === 'string' ? v.stage.toUpperCase() : ''
  if (stageText !== '' && !(DEPLOY_STAGES as readonly string[]).includes(stageText)) return { error: '--stage 는 ROLES · MIGRATE · HEALTH · NGINX 입니다' }
  const restored = v.restored === true
  if (result === 'OK' && (restored || stageText)) return { error: '성공한 배포에는 --restored · --stage 를 쓰지 않습니다' }
  if (result === 'FAIL' && !stageText) return { error: '실패한 배포에는 --stage 가 있어야 합니다' }
  if (restored && stageText !== 'NGINX') return { error: '이전 버전 복귀는 전환 뒤 헬스체크(NGINX) 실패에서만 있습니다' }
  return {
    commit, pr: prText ? Number(prText) : null, result: result as DeployResult, restored,
    stage: stageText ? (stageText as DeployStage) : null,
  }
}

/** 변경 이력 대상 글 — "K-ITAM · 커밋 7자"(디자인 합의, change-control-survey 6절) */
export function deployTargetLabel(commit: string): string {
  return `K-ITAM · ${commit.slice(0, 7)}`
}

/** 변경 이력 한 줄의 배포 표시 — 화면이 "PR #n · 성공" · 붉은 "실패" · 주황 "이전 판으로 복귀" 를 그린다 */
export type DeployMark = { pr: number | null; ok: boolean; restored: boolean }

/** 기록의 `after` 에서 배포 표시를 꺼낸다. 다른 모양이면 null(옛 기록 · 손댄 기록을 지어내지 않는다) */
export function deployMarkOf(after: unknown): DeployMark | null {
  if (typeof after !== 'object' || after === null || Array.isArray(after)) return null
  const a = after as Record<string, unknown>
  if (a.result !== 'OK' && a.result !== 'FAIL') return null
  const pr = typeof a.pr === 'number' && Number.isInteger(a.pr) && a.pr > 0 ? a.pr : null
  return { pr, ok: a.result === 'OK', restored: a.restored === true }
}

