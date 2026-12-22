// 운영 배포 기록(02-data-model "deploy_record", 05-operations "배포 기록과 성공 알림", 03-decisions 13-304 · 리뷰 R-258).
// 쓰기는 서버 명령(`npm run deploy:record`)만 — deploy.sh 가 배포 끝에 요청을 받는 벌 컨테이너에서 부른다. 화면 · api 로 열지 않는다.
// 기록 표다 — 고치거나 지우지 않는다(앱 역할은 INSERT · SELECT 만, 13-268). 3년 정리는 변경 이력 정리 작업이 함께 한다.
import { prisma } from '@/core/infra/db'
import { writeDeployChangeLog } from '@/core/app/record/change-log'
import { APP_VERSION } from '@/core/infra/app-version'
import { deployTargetLabel, type DeployInput, type DeployResult, type DeployStage } from '@/core/domain/deploy-record'

/**
 * 배포 한 건을 남긴다 — 배포 기록 한 줄과 변경 이력 `DEPLOY` 한 줄이 한 트랜잭션이다(절대 규칙 6).
 * 변경 이력은 대상 종류 `deploy` · 대상 글 "K-ITAM · 커밋 7자" · 수행자 없음(`source = deploy` → 화면 "자동 배포").
 * 인자 검사는 부르는 쪽(`parseDeployArgs`)이 먼저 한다. 사람 정보는 받지도 적지도 않는다. 버전은 이 명령을 돌리는 컨테이너의 앱 버전이다
 * (13-315 · 리뷰 R-267 설치한 버전 이력).
 */
export async function recordDeploy(input: DeployInput, at = new Date(), version = APP_VERSION): Promise<{ id: string }> {
  return prisma.$transaction(async (tx) => {
    const row = await tx.deployRecord.create({
      data: { at, commit: input.commit, pr: input.pr, result: input.result, restored: input.restored, stage: input.stage, version },
      select: { id: true },
    })
    await writeDeployChangeLog(tx, {
      entity: 'deploy', entityId: row.id, type: 'DEPLOY', label: deployTargetLabel(input.commit), action: 'CREATE',
      after: { commit: input.commit, pr: input.pr, version, result: input.result, restored: input.restored, stage: input.stage },
    })
    return row
  })
}

/** 월간 내보내기 `배포 기록.csv` 의 한 줄(03-flows 15). 화면으로 가지 않는다 */
export type DeployRow = {
  at: Date
  commit: string
  pr: number | null
  version: string | null
  result: DeployResult
  restored: boolean
  stage: DeployStage | null
}

/**
 * 기간 `[from, to)` 의 배포 기록, 오래된 순. 월간 내보내기(evidence)가 묶음을 만들 때 부른다 — 묶음 생성 자체가 권한을 확인한
 * 뒤이고(자동 생성은 시스템), 사람 정보가 없는 표라 따로 가리지 않는다.
 */
export async function listDeploysBetween(from: Date, to: Date): Promise<DeployRow[]> {
  return prisma.deployRecord.findMany({
    where: { at: { gte: from, lt: to } },
    orderBy: [{ at: 'asc' }, { id: 'asc' }],
    select: { at: true, commit: true, pr: true, version: true, result: true, restored: true, stage: true },
  })
}

/**
 * 지금 버전의 설치 — 그 버전의 가장 이른 성공 배포 기록(관리자 설정 머리 "v0.2.0 · 2026/12/20 설치", 13-315 ③ · 리뷰 R-267).
 * 같은 버전을 다시 배포해도 처음 날이다. 배포 기록이 없으면(개발 · 배포 스크립트를 쓰지 않는 설치) null.
 */
export async function installOf(version: string): Promise<{ at: Date; commit: string } | null> {
  return prisma.deployRecord.findFirst({
    where: { version, result: 'OK' },
    orderBy: [{ at: 'asc' }, { id: 'asc' }],
    select: { at: true, commit: true },
  })
}
