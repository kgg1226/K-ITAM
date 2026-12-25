import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zDay } from '@/core/http/zod'
import { changePersonStatus, updatePerson } from '../service'

const Id = z.string().uuid()

// 상태 변경과 그 밖의 수정은 권한이 다르므로 입력도 갈라 받는다.
const UpdateInput = z.union([
  z.object({
    version: z.number().int().min(0),
    status: z.enum(['ACTIVE', 'ON_LEAVE', 'LEFT']),
    retainUntil: zDay.optional(),
  }),
  z
    .object({
      version: z.number().int().min(0),
      name: z.string().trim().min(1).max(60).optional(),
      orgId: z.string().uuid().nullable().optional(),
      jobRoleId: z.string().uuid().nullable().optional(),
      // 직책(리뷰 R-54) — 40자 · 공백 처리는 service 가 본다
      title: z.string().max(200).nullable().optional(),
      // 근무지(13-257 · 리뷰 R-195) — 접속 위치를 볼 수 있고 켜져 있을 때만 service 가 받는다
      workLocationId: z.string().uuid().nullable().optional(),
      // 고용 형태 · 소속 업체 · 종료 예정일(03-flows 39 · 리뷰 R-254) — 업체 60자 · 임직원 금지는 service 가 본다
      employment: z.enum(['EMPLOYEE', 'EXTERNAL']).optional(),
      vendor: z.string().max(200).nullable().optional(),
      endsOn: zDay.nullable().optional(),
    })
    // 아무 칸도 없는 요청은 version 만 올리고 빈 이력을 남긴다. 거부한다.
    .refine(
      (v) => v.name !== undefined || v.orgId !== undefined || v.jobRoleId !== undefined || v.title !== undefined || v.workLocationId !== undefined
        || v.employment !== undefined || v.vendor !== undefined || v.endsOn !== undefined,
      '수정할 내용이 없습니다.',
    ),
])

type Params = { params: Promise<{ id: string }> }

export const PATCH = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const id = Id.parse((await params).id)
  const input = UpdateInput.parse(await req.json())

  if ('status' in input) {
    await changePersonStatus(ctx, { id, ...input })
    return new Response(null, { status: 204 })
  }
  // 직무가 바뀌면 함께 갱신한 자산 수를 돌려준다. 화면이 그 수를 보여준다.
  return Response.json(await updatePerson(ctx, { id, ...input }))
})
