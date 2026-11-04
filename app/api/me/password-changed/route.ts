import { headers } from 'next/headers'
import { markPasswordChanged } from '@/core/app/account/password'
import { auth } from '@/lib/auth'

export async function POST() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) return new Response(null, { status: 401 })

  await markPasswordChanged(session.user.id)
  return new Response(null, { status: 204 })
}
