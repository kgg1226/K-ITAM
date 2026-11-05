import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { listAssets, registerAsset } from '../service'

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

const AssetInput = z.object({
  name: z.string().trim().min(1).max(120),
  serial: z.string().trim().min(1).max(120).nullable(),
  classId: z.string().uuid().nullable(),
  attrs: z.record(z.string(), z.unknown()),
  model: z.string().trim().max(120).nullable(),
  osProduct: z.string().trim().max(60).nullable(),
  osRelease: z.string().trim().max(60).nullable(),
  osEdition: z.string().trim().max(60).nullable(),
  warrantyUntil: Day.nullable(),
  eolUntil: Day.nullable(),
})

export const GET = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const p = new URL(req.url).searchParams
  return Response.json(
    await listAssets(ctx, {
      classId: p.get('classId') ?? undefined,
      opStatus: (p.get('opStatus') as never) ?? undefined,
      incidentStatus: (p.get('incidentStatus') as never) ?? undefined,
      holderId: p.get('holderId') ?? undefined,
      orgId: p.get('orgId') ?? undefined,
      q: p.get('q') ?? undefined,
    }),
  )
})

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await registerAsset(ctx, AssetInput.parse(await req.json())), { status: 201 })
})

export { AssetInput }
