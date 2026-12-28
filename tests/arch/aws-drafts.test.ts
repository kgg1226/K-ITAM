// AWS 정책 · 수명 규칙 초안(deploy/aws/) 구조 테스트 — 03-decisions 13-333 · 리뷰 R-281, 정본 docs/design/08-cloud.md.
// 운영자가 자리표시만 바꿔 붙여 넣는 파일이라, 08-cloud 의 원칙(지우기 없음 · 동작 * 없음 · main 하나 · 숫자)을 여기서 지킨다.
import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = join(__dirname, '..', '..')
const DIR = join(ROOT, 'deploy/aws')
const raw = (f: string) => readFileSync(join(DIR, f), 'utf8')
const json = (f: string) => JSON.parse(raw(f)) as Record<string, unknown>
type Stmt = { Sid?: string; Effect: string; Action: string | string[]; Resource?: string | string[]; Principal?: unknown; Condition?: Record<string, Record<string, unknown>> }
const stmts = (f: string) => (json(f).Statement as Stmt[])
const list = (v: string | string[] | undefined) => (v === undefined ? [] : Array.isArray(v) ? v : [v])
const actions = (f: string) => stmts(f).flatMap((s) => list(s.Action))

const BASE = ['backup-bucket-lifecycle.json', 'deploy-role-policy.json', 'deploy-role-trust.json', 'ecr-lifecycle.json', 'instance-role-policy.json']
const OPTIONAL = ['cloud-read-policy.json', 'instance-role-cloud.json', 'instance-role-route53.json']
const POLICIES = ['instance-role-policy.json', 'instance-role-route53.json', 'instance-role-cloud.json', 'cloud-read-policy.json', 'deploy-role-policy.json']
/** 자원 단위 권한을 받지 않아 자원 `*` 를 쓸 수밖에 없는 동작 — README "정해 둔 것" */
const STAR_OK = ['ecr:GetAuthorizationToken', 'route53:ListHostedZonesByName', 'route53:GetChange', 'ssm:GetCommandInvocation', 'ce:GetCostAndUsage', 'organizations:ListAccounts', 'backup:ListProtectedResources',
  // 외부 공개 판정(08-cloud · R-271) — Describe 동작은 자원 단위 권한을 받지 않는다(AWS 서비스 인가 참조)
  'ec2:DescribeInstances', 'ec2:DescribeSecurityGroups', 'elasticloadbalancing:DescribeLoadBalancers', 'rds:DescribeDBInstances',
  // 클라우드 네트워크 구성도(08-cloud 출처 13 · 14, R-294) — VPC 안내서 목록 정책 예시 · 서비스 권한 안내서에서 자원 종류가 없는 읽기 동작
  'ec2:DescribeVpcs', 'ec2:DescribeSubnets', 'ec2:DescribeRouteTables', 'ec2:DescribeInternetGateways', 'ec2:DescribeNatGateways',
  'ec2:DescribeVpcPeeringConnections', 'elasticloadbalancing:DescribeTargetGroups', 'elasticloadbalancing:DescribeTargetHealth']

describe('AWS 초안 — deploy/aws (08-cloud, 13-333 · 리뷰 R-281)', () => {
  it('기본 다섯 · 조건부 둘 · README 가 있고 모두 JSON 으로 읽힌다', () => {
    const files = readdirSync(DIR).sort()
    expect(files).toEqual([...BASE, ...OPTIONAL, 'README.md'].sort())
    for (const f of [...BASE, ...OPTIONAL]) expect(() => json(f), f).not.toThrow()
    const readme = raw('README.md')
    for (const f of [...BASE, ...OPTIONAL]) expect(readme, `README 에 ${f} 가 없다`).toContain(`\`${f}\``)
  })

  it('실제 계정 ID(12자리 숫자)가 없다 — 자리표시만', () => {
    for (const f of readdirSync(DIR)) expect(raw(f).match(/(?<!\d)\d{12}(?!\d)/g), f).toBeNull()
    expect(raw('instance-role-policy.json')).toContain('<ACCOUNT_ID>')
    expect(raw('deploy-role-trust.json')).toContain('<ACCOUNT_ID>')
  })

  it('정책은 허용만, 동작 `*` · 서비스 전체(`s3:*`) 없음, 자원 `*` 는 정해 둔 동작에만', () => {
    for (const f of POLICIES) {
      for (const s of stmts(f)) {
        expect(s.Effect, `${f} ${s.Sid}`).toBe('Allow')
        for (const a of list(s.Action)) expect(a, `${f} ${s.Sid}`).not.toMatch(/(^\*$|:\*$)/)
        if (list(s.Resource).includes('*')) for (const a of list(s.Action)) expect(STAR_OK, `${f} ${s.Sid} 의 ${a} 는 자원을 좁힐 수 있다`).toContain(a)
      }
    }
  })

  it('인스턴스 역할에 지우기 · 수명 규칙 바꾸기 권한이 없다 — 침해되어도 백업 · 세션 기록을 지우지 못한다', () => {
    for (const f of ['instance-role-policy.json', 'instance-role-route53.json', 'instance-role-cloud.json', 'cloud-read-policy.json']) {
      for (const a of actions(f)) expect(a, f).not.toMatch(/^s3:(Delete|PutLifecycle|PutBucket|PutObjectAcl)|^ecr:(Put|Delete|Batch(Delete)|Upload|Initiate|Complete)/)
    }
    const s3 = stmts('instance-role-policy.json').filter((s) => list(s.Action).some((a) => a.startsWith('s3:')))
    expect([...new Set(s3.flatMap((s) => list(s.Action)))].sort()).toEqual(['s3:GetEncryptionConfiguration', 's3:GetObject', 's3:ListBucket', 's3:PutObject'])
    // 세션 기록 접두어에는 올리기만 — 읽기도 없다
    const session = s3.filter((s) => list(s.Resource).some((r) => r.endsWith('/session/*')))
    expect(session.flatMap((s) => list(s.Action))).toEqual(['s3:PutObject'])
  })

  it('배포 역할 — ECR 저장소 하나에 올리기, 인스턴스 하나에 AWS-RunShellScript 만', () => {
    const send = stmts('deploy-role-policy.json').filter((s) => list(s.Action).includes('ssm:SendCommand'))
    expect(send).toHaveLength(1)
    expect(list(send[0]!.Resource).sort()).toEqual(['arn:aws:ec2:<REGION>:<ACCOUNT_ID>:instance/<EC2_INSTANCE_ID>', 'arn:aws:ssm:<REGION>::document/AWS-RunShellScript'])
    const ecr = stmts('deploy-role-policy.json').filter((s) => list(s.Action).includes('ecr:PutImage'))
    expect(ecr.flatMap((s) => list(s.Resource))).toEqual(['arn:aws:ecr:<REGION>:<ACCOUNT_ID>:repository/<ECR_REPOSITORY>'])
    expect(actions('deploy-role-policy.json').filter((a) => !a.startsWith('ecr:') && !a.startsWith('ssm:'))).toEqual([])
  })

  it('신뢰 조건 — GitHub OIDC, 이 저장소의 main 하나(와일드카드 없음)', () => {
    const t = stmts('deploy-role-trust.json')
    expect(t).toHaveLength(1)
    expect(list(t[0]!.Action)).toEqual(['sts:AssumeRoleWithWebIdentity'])
    expect(JSON.stringify(t[0]!.Principal)).toContain('oidc-provider/token.actions.githubusercontent.com')
    expect(Object.keys(t[0]!.Condition!)).toEqual(['StringEquals'])
    const eq = t[0]!.Condition!.StringEquals!
    expect(eq['token.actions.githubusercontent.com:aud']).toBe('sts.amazonaws.com')
    expect(eq['token.actions.githubusercontent.com:sub']).toBe('repo:<GITHUB_OWNER>/<GITHUB_REPO>:ref:refs/heads/main')
  })

  it('클라우드 읽기 정책 — 목록 읽기 · 청구액 읽기 · 계정 이름 읽기 셋뿐(13-342 · 리뷰 R-288)', () => {
    expect(actions('cloud-read-policy.json').sort()).toEqual([
      'backup:ListProtectedResources', 'ce:GetCostAndUsage', 'ec2:DescribeInstances', 'ec2:DescribeInternetGateways', 'ec2:DescribeNatGateways',
      'ec2:DescribeRouteTables', 'ec2:DescribeSecurityGroups', 'ec2:DescribeSubnets', 'ec2:DescribeVpcPeeringConnections', 'ec2:DescribeVpcs',
      'elasticloadbalancing:DescribeLoadBalancers', 'elasticloadbalancing:DescribeTargetGroups', 'elasticloadbalancing:DescribeTargetHealth',
      'organizations:ListAccounts', 'rds:DescribeDBInstances', 'resource-explorer-2:ListResources',
    ])
  })

  it('route53 — 그 영역의 _acme-challenge TXT 만 바꾼다', () => {
    const ch = stmts('instance-role-route53.json').find((s) => list(s.Action).includes('route53:ChangeResourceRecordSets'))!
    const c = ch.Condition!['ForAllValues:StringEquals']!
    expect(c['route53:ChangeResourceRecordSetsRecordTypes']).toEqual(['TXT'])
    expect(c['route53:ChangeResourceRecordSetsNormalizedRecordNames']).toEqual(['_acme-challenge.<LEDGER_HOST>'])
  })

  it('수명 규칙 숫자가 08-cloud 표와 같다 — 덤프 30 · 세션 기록 365 · 이전 버전 7 · 멀티파트 7 · ECR 3', () => {
    const cloud = readFileSync(join(ROOT, 'docs/design/08-cloud.md'), 'utf8')
    // 문서 쪽 숫자를 먼저 확인한다 — 문서가 바뀌면 이 테스트와 초안을 같이 고친다
    expect(cloud).toMatch(/일일 덤프\(`daily\/`\) \| 올린 뒤 \*\*30일\*\*/)
    expect(cloud).toMatch(/이전 버전이 된 뒤 \*\*7일\*\*/)
    expect(cloud).toMatch(/세션 기록\(`session\/`\) \| 올린 뒤 \*\*365일\*\*/)
    expect(cloud).toMatch(/시작한 뒤 \*\*7일\*\*에 중단/)
    expect(cloud).toMatch(/`imageCountMoreThan` 3/)

    type Rule = { ID: string; Status: string; Filter: { Prefix: string }; Expiration?: { Days?: number; ExpiredObjectDeleteMarker?: boolean }; NoncurrentVersionExpiration?: { NoncurrentDays: number }; AbortIncompleteMultipartUpload?: { DaysAfterInitiation: number } }
    const rules = json('backup-bucket-lifecycle.json').Rules as Rule[]
    expect(rules.every((r) => r.Status === 'Enabled')).toBe(true)
    const by = (p: string) => rules.filter((r) => r.Filter.Prefix === p)
    expect([...new Set(rules.map((r) => r.Filter.Prefix))].sort()).toEqual(['ledger/', 'session/'])
    for (const [p, days] of [['ledger/', 30], ['session/', 365]] as const) {
      const main = by(p).find((r) => r.Expiration?.Days !== undefined)!
      expect(main.Expiration).toEqual({ Days: days })
      expect(main.NoncurrentVersionExpiration).toEqual({ NoncurrentDays: 7 })
      expect(main.AbortIncompleteMultipartUpload).toEqual({ DaysAfterInitiation: 7 })
      // 만료 일수와 삭제 마커 지우기는 한 규칙에 함께 둘 수 없다 — 따로 한 규칙
      const marker = by(p).filter((r) => r.Expiration?.ExpiredObjectDeleteMarker === true)
      expect(marker).toHaveLength(1)
      expect(marker[0]!.Expiration).toEqual({ ExpiredObjectDeleteMarker: true })
    }
    const ecr = (json('ecr-lifecycle.json').rules as { selection: { countType: string; countNumber: number; tagStatus: string }; action: { type: string } }[])
    expect(ecr).toHaveLength(1)
    expect(ecr[0]!.selection).toEqual({ tagStatus: 'any', countType: 'imageCountMoreThan', countNumber: 3 })
    expect(ecr[0]!.action.type).toBe('expire')
  })

  it('step-9-ec2 1-3 · 1-4 · 1-5 · 2-1 · 2-2 줄이 초안 파일을 가리킨다', () => {
    const ec2 = readFileSync(join(ROOT, 'docs/implementation/step-9-ec2.md'), 'utf8')
    const row = (n: string) => ec2.split('\n').find((l) => l.startsWith(`| ${n} |`)) ?? ''
    expect(row('1-3')).toContain('deploy/aws/README.md')
    expect(row('1-4')).toContain('deploy/aws/backup-bucket-lifecycle.json')
    expect(row('1-5')).toContain('deploy/aws/ecr-lifecycle.json')
    expect(row('2-1')).toContain('deploy/aws/instance-role-policy.json')
    expect(row('2-2')).toContain('deploy/aws/deploy-role-trust.json')
    expect(row('2-2')).toContain('deploy/aws/deploy-role-policy.json')
  })
})
