// 순수 함수만 둔다. Prisma·zod·next 를 import 하지 않는다.
// 직무로 사람을 고르는 규칙이 여기 있다 — DB 없이 돌려 확인할 수 있어야 한다.
import type { PersonDto } from '@/modules/directory/reads'
import type { AssignChoicesDto, JobRolePickDto } from './dto'

/**
 * 할당 묶음이 고를 수 있는 것을 만든다. **직무를 그룹으로 쓴다** — 새 표 없이(04-usage-feedback 17).
 *
 * - 퇴사자는 빠진다. 계정을 줄 수 없다.
 * - 직무로 고르는 사람은 **재직자(`ACTIVE`)만**이다. 휴직은 "자산과 계정을 그대로 두는" 상태라(06-glossary)
 *   직무로 해제할 때 함께 풀리면 안 되고, 할당할 때만 넣으면 할당과 해제가 다른 사람을 고른다.
 * - 직무로 들어오지 않는 사람은 수로 알린다 — 직무가 없는 재직자, 휴직자.
 */
export function assignChoicesOf(
  people: Pick<PersonDto, 'id' | 'name' | 'status' | 'jobRoleId' | 'jobRoleName'>[],
): AssignChoicesDto {
  const open = people.filter((p) => p.status !== 'LEFT')
  const roles = new Map<string, JobRolePickDto>()
  let activeWithoutJobRole = 0
  let onLeave = 0

  for (const p of open) {
    if (p.status === 'ON_LEAVE') {
      onLeave += 1
      continue
    }
    if (!p.jobRoleId) {
      activeWithoutJobRole += 1
      continue
    }
    const role = roles.get(p.jobRoleId) ?? {
      jobRoleId: p.jobRoleId, name: p.jobRoleName ?? '', activePersonIds: [],
    }
    role.activePersonIds.push(p.id)
    roles.set(p.jobRoleId, role)
  }

  return {
    people: open.map((p) => ({ id: p.id, name: p.name })),
    jobRoles: [...roles.values()].sort((a, b) => a.name.localeCompare(b.name, 'ko')),
    activeWithoutJobRole,
    onLeave,
  }
}
