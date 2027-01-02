// 왼쪽 메뉴 계정 — 이 시스템에 로그인하는 계정(screens "계정", 03-flows 22). 최고 관리자만.
// 주소에 사람(`?user=`)이 없으면 로그인 계정 목록, 있으면 그 사람의 권한이다.
import Link from 'next/link'
import { ListReturnLink, RememberList } from '@/core/ui/list-return'
import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { orNotFound } from '@/core/http/page-guard'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canManagePermissions } from '@/core/domain/auth/policy'
import {
  LOGIN_LOCKED, LOGIN_SUPER, defaultAfterTransfer, filterLogins,
} from '@/core/domain/auth/login-list'
import { kstDayOf } from '@/core/domain/day'
import { filterSentence, pickMany, pickOp, queryText, type QueryValue } from '@/core/domain/multi-filter'
import { LIST_PAGE_SIZE, LIST_PAGE_SIZES, pageParam, pageRange, sizeParam } from '@/core/domain/page-range'
import { personSubText } from '@/core/domain/person-sub'
import { getUserPermissions } from '@/core/app/access/admin'
import { isCompanyLoginOn } from '@/core/app/access/company'
import { listLoginAccounts, type LoginAccountDto } from '@/core/app/access/login-accounts'
import { multiDeviceOn } from '@/core/app/access/multi-device'
import { managedByOf } from '@/core/slots'
import { UserPermEditor } from '@/core/ui/admin-users'
import { FilterBar } from '@/core/ui/filter-bar'
import { ListEmpty } from '@/core/ui/list-empty'
import { CreateAccount, DeleteAccount, ReleaseSuperadmin, TransferSuperadmin } from '@/core/ui/login-accounts'
import { PageHead } from '@/core/ui/page-head'
import { Pager } from '@/core/ui/pager'
import { StatusFilter } from '@/core/ui/status-filter'
import { adminText, loginAccountText as t } from '@/core/locales/ko'

type Query = { user?: string; show?: QueryValue; showOp?: QueryValue; q?: string; page?: string; size?: string }

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: t.title }

export default async function AdminUsersPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<Query>
}) {
  const ctx = await requireCtx()
  // 화면이 있다는 것도 드러내지 않는다 — 판정은 policy 한 곳에 둔다
  if (!canManagePermissions(ctx)) notFound()
  const { locale } = await props.params
  const raw = await props.searchParams
  // 글자 조건은 공용 함수로 읽는다 — 같은 이름이 여럿이면 첫 값, 널 문자 제거(13-425 ④ · 리뷰 R-382)
  const q = { ...raw, user: queryText(raw.user), q: queryText(raw.q) }
  const base = `/${locale}/admin/users`
  const userId = typeof q.user === 'string' && q.user ? q.user : null

  return (
    <section className="admin">
      <PageHead title={t.title} primary={userId ? undefined : <CreateAccount base={base} companyLogin={isCompanyLoginOn()} />} />
      {userId
        ? <UserPermissions ctx={ctx} userId={userId} base={base} />
        : <><RememberList list="login-accounts" /><LoginAccounts ctx={ctx} q={q} base={base} loginHref={`/${locale}/login`} /></>}
    </section>
  )
}

/** 한 사람의 권한 */
async function UserPermissions({ ctx, userId, base }: { ctx: Ctx; userId: string; base: string }) {
  const dto = await orNotFound(getUserPermissions(ctx, userId))
  // 관리 책임자 칸은 사람으로 찾는다 — 계정에 이어진 임직원의 것(단계 U-5)
  const managed = dto.personId ? (await managedByOf(ctx, [dto.personId])).get(dto.personId) ?? [] : []
  return (
    <>
      {/* 같은 탭에서 마지막으로 본 계정 목록으로(13-439 · 리뷰 R-400) */}
      <p className="admin__back"><ListReturnLink list="login-accounts" path={base}>{t.back}</ListReturnLink></p>
      <UserPermEditor key={dto.userId} dto={dto} managed={managed} multiDevice={await multiDeviceOn()} />
    </>
  )
}

/** 로그인 계정 목록(03-flows 22) — 필터 버튼 · 검색 · 표. 행 끝은 본인 [이관], 다른 최고 관리자 [해제], 본인 밖의 모든 줄 [삭제] */
async function LoginAccounts({ ctx, q, base, loginHref }: { ctx: Ctx; q: Query; base: string; loginHref: string }) {
  const { rows, groups } = await listLoginAccounts(ctx)
  const labels: Record<string, string> = {
    [LOGIN_SUPER]: adminText.superadmin, ...Object.fromEntries(groups.map((g) => [g.id, g.name])), [LOGIN_LOCKED]: t.filterLocked,
  }
  const values = [LOGIN_SUPER, ...groups.map((g) => g.id), LOGIN_LOCKED]
  const selected = pickMany(q.show, values)
  const op = pickOp(q.showOp, true)
  const term = typeof q.q === 'string' ? q.q.trim().slice(0, 60) : ''
  const found = filterLogins(rows, { term, selected, op, values })
  const size = sizeParam(q.size, LIST_PAGE_SIZES, LIST_PAGE_SIZE)
  const range = pageRange(found.rows.length, size, pageParam(q.page))
  const showKeep = { show: selected, showOp: selected.length > 1 && op === 'and' ? 'and' : undefined }
  const otherKeep = { q: term || undefined, size: size === LIST_PAGE_SIZE ? undefined : String(size) }
  const sentence = filterSentence([{ labels: selected.map((v) => labels[v]!), op }], found.rows.length)
  const me = rows.find((r) => r.me)

  return (
    <>
      <FilterBar
        label={t.search}
        keep={{ ...showKeep, size: otherKeep.size }}
        buttons={(
          <StatusFilter
            path={base} param="show" selected={selected} op={op} overlappable collapseEmpty label={t.filterLabel} keep={otherKeep}
            items={[
              { value: null, label: t.active, count: found.inUse },
              ...values.map((v) => ({ value: v, label: labels[v]!, count: found.counts[v]! })),
            ]}
          />
        )}
        search={(
          <div>
            <label htmlFor="q">{t.search}</label>
            <input id="q" name="q" type="search" defaultValue={term} />
          </div>
        )}
      />
      {sentence && <p className="filter-sentence">{sentence}</p>}
      {found.rows.length === 0 ? (
        <ListEmpty filtered={rows.length > 0} empty={t.empty} resetHref={base} />
      ) : (
        <div className="table-scroll accounts__scroll">
          <table className="accounts accounts--read logins">
            <colgroup>
              <col className="logins__c-name" /><col className="logins__c-email" /><col /><col className="logins__c-last" />
              <col className="logins__c-status" /><col className="logins__c-end" />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">{t.colName}</th><th scope="col">{t.colEmail}</th><th scope="col">{t.colPerms}</th>
                <th scope="col">{t.colLastLogin}</th><th scope="col">{t.colStatus}</th>
                <th scope="col"><span className="sr-only">{t.colAction}</span></th>
              </tr>
            </thead>
            <tbody>
              {found.rows.slice(range.skip, range.skip + size).map((r) => (
                <tr key={r.userId} data-user={r.userId}>
                  <td>
                    <Link href={`${base}?user=${encodeURIComponent(r.userId)}`}>{r.name}</Link>
                    {r.me && <> <span className="logins__me">{t.me}</span></>}
                    {r.sub && <span className="person-sub">{personSubText(r.sub)}</span>}
                  </td>
                  <td className="mono logins__email" title={r.email}>{r.email}</td>
                  <td><Perms r={r} /></td>
                  <td className="logins__last">{r.lastLoginAt ? kstDayOf(new Date(r.lastLoginAt))!.replaceAll('-', '/') : adminText.beforeFirstLogin}</td>
                  <td><Status r={r} /></td>
                  <td className="accounts__end logins__end">
                    {r.superadmin && r.me && me && (
                      <TransferSuperadmin loginHref={loginHref} groups={groups} initial={defaultAfterTransfer(me.groupIds, groups)} />
                    )}
                    {r.superadmin && !r.me && <ReleaseSuperadmin userId={r.userId} name={r.name} email={r.email} after={r.tags} />}
                    {!r.me && <DeleteAccount userId={r.userId} name={r.name} email={r.email} perms={r.superadmin ? [adminText.superadmin] : r.tags} />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {found.rows.length > 0 && (
        <Pager path={base} range={range} total={found.rows.length} keep={{ ...showKeep, ...otherKeep }} sizes={LIST_PAGE_SIZES} size={size} defaultSize={LIST_PAGE_SIZE} />
      )}
    </>
  )
}

function Perms({ r }: { r: LoginAccountDto }) {
  if (r.superadmin) return <span className="tag tag--warn">{adminText.superadmin}</span>
  if (r.tags.length === 0) return <span className="tag tag--quiet">{adminText.noGroup}</span>
  return <span className="logins__tags">{r.tags.map((g) => <span key={g} className="tag tag--quiet">{g}</span>)}</span>
}

function Status({ r }: { r: LoginAccountDto }) {
  if (r.lock) return <span className="tag tag--quiet">{adminText.lock[r.lock]}</span>
  if (r.mustChangePassword) return <span className="tag tag--quiet">{t.mustChange}</span>
  return <span className="tag tag--ok">{t.active}</span>
}
