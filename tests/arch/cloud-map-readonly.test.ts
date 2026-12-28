// 클라우드 구성도 수집은 읽기만 한다(03-flows 43 "수집", 08-cloud 읽기 정책 · 리뷰 R-294).
// 수집 코드가 부르는 AWS 동작 이름은 Describe · List · Get 으로 시작해야 하고, 모두 08-cloud 의 읽기 정책 초안에 있어야 한다.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = join(__dirname, '../..')
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8')

/** aws.ts 의 listAwsMapInputs 몸통 — 다음 export 앞까지 */
function mapBody(): string {
  const s = read('core/app/cloud/aws.ts')
  const i = s.indexOf('export async function listAwsMapInputs')
  expect(i, 'listAwsMapInputs 를 못 찾았다').toBeGreaterThan(0)
  const j = s.indexOf('\nexport ', i + 10)
  return s.slice(i, j < 0 ? undefined : j)
}

describe('클라우드 구성도 수집 — 읽기 동작만', () => {
  const body = mapBody()
  const actions = [...new Set([...body.matchAll(/['"]((?:Describe|List|Get|Create|Delete|Modify|Put|Update|Attach|Detach|Run|Start|Stop|Terminate|Authorize|Revoke)[A-Za-z]+)['"]/g)].map((m) => m[1]!))].sort()

  it('동작 이름을 읽었다 — 이 검사의 식이 틀리지 않았다', () => {
    expect(actions.length).toBeGreaterThanOrEqual(12)
  })

  it('Describe · List · Get 만 부른다', () => {
    expect(actions.filter((a) => !/^(Describe|List|Get)/.test(a))).toEqual([])
  })

  it('부르는 동작은 모두 읽기 정책 초안(deploy/aws/cloud-read-policy.json)에 있다', () => {
    const policy = JSON.parse(read('deploy/aws/cloud-read-policy.json')) as { Statement: { Action: string | string[] }[] }
    const allowed = new Set(policy.Statement.flatMap((s) => (Array.isArray(s.Action) ? s.Action : [s.Action])).map((a) => a.split(':')[1]))
    expect(actions.filter((a) => !allowed.has(a))).toEqual([])
  })

  it('collectCloudMap 은 AWS 를 listAwsMapInputs 로만 부른다', () => {
    const s = read('core/app/cloud/map.ts')
    expect(s).not.toMatch(/awsQuery|signed\(/)
  })
})
