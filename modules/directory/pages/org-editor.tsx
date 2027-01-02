'use client'

import { useRef, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { MoreMenu, type MoreItem } from '@/core/ui/more-menu'
import { PersonPick, type PickPerson } from '@/core/ui/person-pick'
import { sendWithConfirm, useConfirm, withConfirm } from '@/core/ui/confirm-dialog'
import { ko } from '../locales/ko'
import { orgNameKey, sharePct } from '../rules'
import { orgSubtreeIds, type OrgRow } from './org-rows'

type Sent = { ok: true; data: unknown } | { ok: false; message: string }

async function call(url: string, method: string, body?: unknown): Promise<Sent> {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!res.ok) {
    const j = await res.json().catch(() => ({ message: ko.failed }))
    return { ok: false, message: j.message ?? ko.failed }
  }
  return { ok: true, data: res.status === 204 ? null : await res.json().catch(() => null) }
}

/**
 * 서버가 이름 겹침(13-178)으로 막았는가 — 그 문구를 이름 칸 아래에 둔다(screens 조직 "같은 이름"). 다른 오류는 폼 아래 그대로다.
 * 서버 문구가 정본이라 같은 함수(`ko.orgNameTaken`)로 만든 글과 맞춰 본다.
 */
function isNameTaken(message: string, name: string): boolean {
  return message === ko.orgNameTaken(orgNameKey(name))
}

/**
 * 조직 이름 칸 — 이름 겹침 오류가 있을 때만 칸 아래 글을 두고, 그때만 `aria-invalid` · `aria-describedby` 로 잇는다(Modern Web Guidance
 * `forms` · `accessible-error-announcement` — 숨긴 글을 describedby 로 이으면 읽히므로 보일 때만 잇는다). 고치기 시작하면 오류를 걷는다.
 */
function NameField({ id, value, onChange, error, inputRef }: {
  id: string; value: string; onChange: (v: string) => void; error: string; inputRef: React.RefObject<HTMLInputElement | null>
}) {
  const errorId = `${id}-error`
  return (
    <div>
      <label htmlFor={id}>{ko.orgName}</label>
      <input id={id} ref={inputRef} value={value} maxLength={60} required onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? 'true' : 'false'} aria-describedby={error ? errorId : undefined} />
      {error && <p id={errorId} className="field-error org__name-error">{error}</p>}
    </div>
  )
}

/** 상위 조직 고르기 — 맨 위(최상위)와 다른 조직. `exclude` 는 고를 수 없는 조직(자기와 하위). */
function ParentSelect({ id, rows, value, onChange, exclude }: {
  id: string; rows: OrgRow[]; value: string; onChange: (v: string) => void; exclude?: Set<string>
}) {
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{ko.orgParentNone}</option>
      {rows
        .filter(({ node }) => !exclude?.has(node.id))
        .map(({ node, depth, label }) => (
          <option key={node.id} value={node.id}>{' '.repeat(depth * 2)}{label}</option>
        ))}
    </select>
  )
}

/**
 * 고른 조직의 머리 카드(우측, 03-decisions ⑩ S-4 · 정본 Ex07) — 이름 · 경로, 조직장 · 구성원 n명 · 보유 자산 n대. "수정" 을 누르면
 * 같은 자리가 이름 · 상위 조직(screens "이동" — 순환 · 깊이는 updateOrg 가 막는다) · 조직장을 고치는 칸이 된다. 순서 · 삭제는 ⋯ 안에(S-2).
 *
 * `canDelete` — 조직 지우기는 `directory` 삭제다(05-questions U3-9). 고치기 · 옮기기 · 순서 · 조직장은 수정이다.
 * 구성원 수는 조직도의 숫자와 같다 — 하위 조직 포함, 퇴사자 제외(03-decisions 13-44). 아래 구성원 표는 바로 속한 사람만이라 줄 수와 다를 수 있다.
 * `assetCount` — 그 조직과 하위 조직 사람의 보유 자산(폐기 제외, **퇴사한 사용자의 자산도** — 누르면 간 자산 목록 `?orgId=` 와
 * 같은 집합, 03-decisions 13-53). `asset.holder` 가 숨김이면 `null` 이고 칸째 없다.
 * `head` — 지금 조직장. 조직장 칸은 검색형 한 사람 칸(13-362 · 13-367 ③)이고 후보는 이 조직에 바로 속한 재직자(03-flows 6,
 * 범위 `orgHead`). 고르는 것을 막는 것은 service 다.
 */
export function OrgDetail({
  row, rows, base, canManage, canDelete, headHref, head, assetCount, assetsHref, membersHref,
  allPeople, allAssets, direct, cost, split,
}: {
  row: OrgRow; rows: OrgRow[]; base: string; canManage: boolean; canDelete: boolean
  headHref: string | null; head: PickPerson | null; assetCount: number | null; assetsHref: string
  /** 구성원 n명 → 그 조직(하위 포함)의 퇴사 제외 임직원 목록(03-decisions 13-53) */
  membersHref: string
  /** 회사 전체 인원(최상위 조직들의 하위 포함 인원 합, 퇴사자 제외) — "회사의 n%" 의 분모(리뷰 R-159) */
  allPeople: number
  /** 회사 전체 보유 자산(최상위 조직들의 보유 자산 합). `asset.holder` 가 숨김이면 null */
  allAssets: number | null
  /** 이 조직에 바로 속한 사람(퇴사자 제외) */
  direct: number
  /** 셋째 카드 — 위 층 모듈의 소프트웨어 월간 비용 조각(볼 수 없으면 비어 두 카드가 줄을 나눈다, 시안 README 조직도) */
  cost?: ReactNode
  /** 카드 아래 "구성원 n명의 소속" */
  split?: ReactNode
}) {
  const router = useRouter()
  const n = row.node
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(n.name)
  const [parentId, setParentId] = useState(n.parentId ?? '')
  const [headId, setHeadId] = useState(n.headId ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [nameError, setNameError] = useState('')
  const nameRef = useRef<HTMLInputElement>(null)
  const [notice, setNotice] = useState('')
  const { ask, dialog } = useConfirm()

  async function run(steps: () => Promise<Sent>, done?: string, sentName?: string) {
    setBusy(true); setError(''); setNameError(''); setNotice('')
    const out = await steps()
    setBusy(false)
    if (!out.ok) {
      // 이름 겹침은 이름 칸 아래에 두고 그 칸으로 초점을 옮긴다 — 칸의 오류가 읽힌다
      if (sentName !== undefined && isNameTaken(out.message, sentName)) { setNameError(out.message); nameRef.current?.focus() }
      else setError(out.message)
      return false
    }
    if (done) setNotice(done)
    router.refresh()
    return true
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    // 상위 · 조직장을 바꾸지 않았으면 보내지 않는다 — 이동 · 조직장 검사를 공연히 돌리지 않게
    const moved = (n.parentId ?? '') !== parentId
    const headChanged = (n.headId ?? '') !== headId
    const ok = await run(() => call(`/api/directory/orgs/${n.id}`, 'PATCH', {
      version: n.version, name,
      ...(moved ? { parentId: parentId || null } : {}),
      ...(headChanged ? { headId: headId || null } : {}),
    }), ko.orgSaved, name)
    if (ok) setEditing(false)
  }

  /** 형제와 sortOrder 를 맞바꾼다. version 을 각각 넘기므로 남이 먼저 고쳤으면 막힌다. */
  function swap(delta: -1 | 1) {
    const other = row.siblings[row.index + delta]
    if (!other) return
    void run(async () => {
      const first = await call(`/api/directory/orgs/${n.id}`, 'PATCH', { version: n.version, sortOrder: other.sortOrder })
      if (!first.ok) return first
      return call(`/api/directory/orgs/${other.id}`, 'PATCH', { version: other.version, sortOrder: n.sortOrder })
    })
  }

  async function remove() {
    setBusy(true); setError(''); setNotice('')
    const url = `/api/directory/orgs/${n.id}`
    const res = await sendWithConfirm(
      (confirmed) => fetch(withConfirm(url, confirmed), { method: 'DELETE' }),
      (lines) => ask({ title: ko.orgDeleteTitle(n.name), lines, action: ko.remove, danger: true }),
    )
    setBusy(false)
    if (!res) return
    if (!res.ok) { setError((await res.json().catch(() => ({ message: ko.failed }))).message ?? ko.failed); return }
    router.refresh(); router.replace(base)
  }

  const more: MoreItem[] = [
    { label: ko.up, onSelect: () => swap(-1), disabled: busy || row.index === 0 },
    { label: ko.down, onSelect: () => swap(1), disabled: busy || row.index === row.siblings.length - 1 },
    ...(canDelete ? [{ label: ko.remove, onSelect: () => void remove(), danger: true, disabled: busy }] : []),
  ]

  if (editing) {
    return (
      <form className="side-card" onSubmit={save} aria-label={`${n.name} ${ko.orgEditTitle}`}>
        <div className="side-card__head">
          <h2>{n.name} <span className="side-card__sub">{ko.orgEditTitle}</span></h2>
        </div>
        <div className="class-edit__grid">
          <NameField id="org-edit-name" value={name} error={nameError} inputRef={nameRef}
            onChange={(v) => { setName(v); setNameError('') }} />
          <div>
            <label htmlFor="org-edit-parent">{ko.orgParent}</label>
            <ParentSelect id="org-edit-parent" rows={rows} value={parentId} onChange={setParentId} exclude={orgSubtreeIds(n)} />
          </div>
          <div>
            <label htmlFor="org-edit-head">{ko.orgHead}</label>
            <PersonPick
              id="org-edit-head" source={`/api/directory/people?pick=orgHead&org=${n.id}`} label={ko.orgHead}
              value={head} onChange={(p) => setHeadId(p?.id ?? '')} emptyLabel={ko.orgHeadNone} describedBy="org-edit-head-help"
            />
            <p id="org-edit-head-help" className="org-head__help">{ko.orgHeadHelp}</p>
          </div>
        </div>
        {error && <p className="org__error" role="alert">{error}</p>}
        <div className="side-card__actions">
          <button type="button" className="btn" disabled={busy}
            onClick={() => { setEditing(false); setName(n.name); setParentId(n.parentId ?? ''); setHeadId(n.headId ?? ''); setError(''); setNameError('') }}>
            {ko.cancel}
          </button>
          <button type="submit" className="btn btn--primary" disabled={busy}>{ko.save}</button>
        </div>
      </form>
    )
  }

  return (
    <section className="side-card org-head" aria-labelledby="org-head-title">
      <div className="side-card__head">
        <div className="class-edit__title">
          <h2 id="org-head-title">{n.name}</h2>
          <p className="class-edit__path">{row.path.join(' › ')}</p>
        </div>
        <div className="class-edit__tags">
          {canManage && (
            <button type="button" className="btn" disabled={busy} onClick={() => { setEditing(true); setNotice('') }}>
              {ko.edit}
            </button>
          )}
          {canManage && <MoreMenu items={more} label={`${n.name} ${ko.orgMore}`} />}
          <Link className="side-card__close" href={base} scroll={false} aria-label={ko.cancel}>×</Link>
        </div>
      </div>
      {/* 조직장 — 이름 · 링크(13-43). 없으면 "—" */}
      <p className="org-head__lead">
        {n.headName && <span className="org-head__avatar" aria-hidden>{n.headName.slice(0, 1)}</span>}
        <span className="org-head__lead-label">{ko.orgHead}</span>
        {n.headName && headHref ? <Link href={headHref}>{n.headName}</Link> : <span>—</span>}
      </p>
      {/* 숫자 카드 — 구성원 · 보유 자산(이 모듈) · 소프트웨어 월간 비용(위 층 조각). 막대는 회사 전체에서 차지하는 비율 */}
      <div className="org-figs">
        <dl className="org-head__stats">
          <FigCard
            label={ko.orgMembers} value={n.peopleCount} unit={ko.orgPeopleUnit} all={allPeople}
            href={n.peopleCount > 0 ? membersHref : null}
            text={ko.orgMemberCount} sub={ko.orgDirectPeople(direct)}
          />
          {assetCount !== null && (
            <FigCard
              label={ko.orgAssets} value={assetCount} unit={ko.orgAssetUnit} all={allAssets ?? 0}
              href={assetsHref} text={ko.orgAssetCount} sub={ko.orgAssetsScope}
            />
          )}
        </dl>
        {cost}
      </div>
      {split}
      {dialog}
      {notice && <p className="org__notice" role="status">{notice}</p>}
      {error && <p className="org__error" role="alert">{error}</p>}
    </section>
  )
}

/**
 * 숫자 카드 하나 — 큰 숫자(28px, 누르면 거른 목록) · 회사 전체 대비 막대 · 보조 줄 "회사의 n% · …". 회사 전체가 0 이면 막대 · 비율을 빼고
 * 보조 줄만(시안 README 공통 2 — 빈 막대를 그리지 않는다). 막대는 같은 값을 `aria-label` 로 준다.
 */
function FigCard({ label, value, unit, all, href, text, sub }: {
  label: string; value: number; unit: string; all: number; href: string | null; text: (n: number) => string; sub: string
}) {
  const pct = sharePct(value, all)
  const big = <><b className="org-fig__num">{value}</b><small className="org-fig__unit">{unit}</small></>
  return (
    <div className="org-fig">
      <dt>{label}</dt>
      <dd className="org-fig__big">{href ? <Link href={href} aria-label={text(value)}>{big}</Link> : <span aria-label={text(value)}>{big}</span>}</dd>
      {pct !== null && (
        <dd className="org-fig__bar" role="img" aria-label={ko.orgShareLabel(label, text(value), text(all))}>
          {/* 0 이면 채움을 그리지 않는다 — 최소 너비 4px 가 값이 있는 것처럼 보였다(리뷰 R-424) */}
          {value > 0 && <i style={{ width: `${Math.min(100, (value / all) * 100)}%` }} />}
        </dd>
      )}
      <dd className="org-fig__sub">{pct !== null ? `${ko.orgShareOfAll(pct)} · ${sub}` : sub}</dd>
    </div>
  )
}

/** 새 조직(우측, 머리의 "조직 추가" 가 `?new=1` 로 연다 — S-2). 만들면 그 조직을 고른 채로 돌아간다. */
export function OrgAdd({ rows, base }: { rows: OrgRow[]; base: string }) {
  const router = useRouter()
  const [parentId, setParentId] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [nameError, setNameError] = useState('')
  const nameRef = useRef<HTMLInputElement>(null)

  async function add(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError(''); setNameError('')
    const out = await call('/api/directory/orgs', 'POST', { parentId: parentId || null, name })
    setBusy(false)
    if (!out.ok) {
      if (isNameTaken(out.message, name)) { setNameError(out.message); nameRef.current?.focus() }
      else setError(out.message)
      return
    }
    router.push(`${base}?org=${(out.data as { id: string }).id}`)
    router.refresh()
  }

  return (
    <form className="side-card" onSubmit={add} aria-label={ko.orgNewTitle}>
      <div className="side-card__head">
        <h2>{ko.orgNewTitle}</h2>
        <Link className="side-card__close" href={base} scroll={false} aria-label={ko.cancel}>×</Link>
      </div>
      <div className="class-edit__grid">
        <NameField id="org-new-name" value={name} error={nameError} inputRef={nameRef}
          onChange={(v) => { setName(v); setNameError('') }} />
        <div>
          <label htmlFor="org-new-parent">{ko.orgParent}</label>
          <ParentSelect id="org-new-parent" rows={rows} value={parentId} onChange={setParentId} />
        </div>
      </div>
      {error && <p className="org__error" role="alert">{error}</p>}
      <div className="side-card__actions">
        <Link className="btn" href={base} scroll={false}>{ko.cancel}</Link>
        <button type="submit" className="btn btn--primary" disabled={busy}>{ko.add}</button>
      </div>
    </form>
  )
}
