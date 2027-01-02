'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { fillAssetNo } from '@/core/domain/asset-no-format'
import { MoreMenu, type MoreItem } from '@/core/ui/more-menu'
import { sendWithConfirm, useConfirm, withConfirm } from '@/core/ui/confirm-dialog'
import type { AssetNoPreviewDto, ClassMoveImpactDto, ClassNodeDto, ClassDto, MovedAttrDto } from '../dto'
import { isValidCode } from '../rules'
import { ko } from '../locales/ko'
import { subtreeIds, type ClassRow } from './class-rows'
import { FormGuard, formSaved } from '@/core/ui/leave-guard'

const pathText = (path: string[]) => (path.length === 0 ? ko.moveRoot : path.join(' > '))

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
 * 다음 번호 미리보기 — 회사 정보의 전역 양식에 입력 중인 분류 코드를 넣는다(05-questions 18절, U12-18 의 답 전까지 지금 규칙).
 * 코드가 규칙(영문 대문자 2~4자)에 맞지 않으면 "—". 말단 분류에만 보인다 — 자산은 말단에만 붙는다.
 */
function NextNo({ preview, code }: { preview: AssetNoPreviewDto; code: string }) {
  const no = isValidCode(code) ? fillAssetNo(preview.format, code, preview.nextSeq, preview.year) : '—'
  return (
    <div className="class-edit__preview">
      <p><span>{ko.nextNo}</span> <code>{no}</code></p>
      <p className="class-edit__preview-note">{ko.nextNoNote}</p>
    </div>
  )
}

/** 옮기면 바뀌는 속성 한 묶음. 비었으면 "없음". */
function AttrLines({ title, items, unit }: { title: string; items: MovedAttrDto[]; unit: string }) {
  return (
    <div className="classification__impact-group">
      <p className="classification__impact-title">{title}</p>
      {items.length === 0 ? (
        <p className="classification__impact-none">{ko.moveNone}</p>
      ) : (
        <ul>
          {items.map((a) => (
            <li key={a.key}>
              {a.label} <span className="classification__code">({a.key})</span>
              {a.assets > 0 && <> — {a.assets}{unit}</>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/**
 * 옮기기(03-flows 20, 03-decisions 6-3) — 새 상위를 고르면 미리보기, 막는 경우는 이유와 함께 확정을 누를 수 없다.
 * 흐름은 예전 그대로이고 자리만 수정 칸 아래로 왔다(05-questions U12-19 의 답 전까지).
 */
function ClassMove({ node, rows, onClose, onMoved }: {
  node: ClassNodeDto; rows: ClassRow[]; onClose: () => void; onMoved: () => void
}) {
  const router = useRouter()
  const [moveTo, setMoveTo] = useState<string | null>(null)
  const [impact, setImpact] = useState<ClassMoveImpactDto | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const inside = subtreeIds(node)

  /** 새 상위를 고르면 미리보기를 불러온다. 바꾸는 것은 없다. */
  async function pick(to: string) {
    setMoveTo(to); setImpact(null); setError('')
    const out = await call(`/api/classification/classes/${node.id}/move?parentId=${encodeURIComponent(to)}`, 'GET')
    if (!out.ok) { setError(out.message); return }
    setImpact(out.data as ClassMoveImpactDto)
  }

  async function confirm(i: ClassMoveImpactDto) {
    setBusy(true); setError('')
    const out = await call(`/api/classification/classes/${node.id}/move`, 'POST', {
      version: i.version, parentId: moveTo === '' ? null : moveTo,
    })
    setBusy(false)
    if (!out.ok) { setError(out.message); return }
    onMoved()
    router.refresh()
  }

  return (
    <section className="side-card classification__move" aria-label={`${node.name} ${ko.moveTitle}`}>
      <h2>{node.name} <span className="classification__code">({node.code})</span> {ko.moveTitle}</h2>
      <div>
        <label htmlFor="move-to">{ko.moveTo}</label>
        <select id="move-to" value={moveTo ?? '-'} disabled={busy} onChange={(e) => pick(e.target.value)}>
          <option value="-" disabled>—</option>
          <option value="">{ko.moveToRoot}</option>
          {rows
            .filter(({ node: n }) => !inside.has(n.id))
            .map(({ node: n, depth }) => (
              <option key={n.id} value={n.id}>{' '.repeat(depth * 2)}{n.name} ({n.code})</option>
            ))}
        </select>
      </div>
      {!impact ? (
        <p className="classification__impact-none">{ko.movePick}</p>
      ) : (
        <div className="classification__impact">
          <dl>
            <dt>{ko.parentLabel}</dt>
            <dd>{pathText(impact.fromParentPath)} → {pathText(impact.toParentPath)}</dd>
            <dt>{ko.moveLevel}</dt>
            <dd>{ko.levels[impact.fromLevel]} → {ko.levels[impact.toLevel]}</dd>
            <dt>{ko.moveChildren}</dt>
            <dd>{impact.childClasses}</dd>
            <dt>{ko.moveAssets}</dt>
            <dd>{impact.assets}</dd>
          </dl>
          {impact.blocked ? (
            <p className="classification__error" role="alert">{ko.moveBlockedText(impact)}</p>
          ) : (
            <>
              <AttrLines title={ko.moveRemoved} items={impact.removed} unit={ko.moveRemovedCount} />
              <AttrLines title={ko.moveNewlyRequired} items={impact.newlyRequired} unit={ko.moveNewlyRequiredCount} />
              <AttrLines title={ko.moveTypeChanged} items={impact.typeChanged} unit={ko.moveRemovedCount} />
              <p className="classification__impact-none">{ko.moveKeep}</p>
            </>
          )}
        </div>
      )}
      {error && <p className="classification__error" role="alert">{error}</p>}
      <div className="side-card__actions">
        <button type="button" className="btn" disabled={busy} onClick={onClose}>{ko.cancel}</button>
        <button
          type="button" className="btn btn--primary"
          disabled={busy || !impact || impact.blocked !== null}
          onClick={() => impact && confirm(impact)}
        >
          {ko.classMoveConfirm}
        </button>
      </div>
    </section>
  )
}

/**
 * 고른 분류의 수정 칸(우측, 03-decisions ⑩ S-4 · 정본 Ex08) — 이름 · 분류 코드를 함께 고친다(screens "수정은 이름과 코드다").
 * 상위 분류는 칸에서 바로 바꾸지 않고 "이동" 으로 미리보기를 거친다(03-flows 20). 순서 바꾸기 · 삭제는 ⋯ 안에(S-2).
 *
 * `canDelete` — 분류 지우기는 `classification` 삭제다(05-questions U3-9). 고치기 · 옮기기 · 순서는 수정이다.
 * "자산 목록에서 보기" 는 칸 아래 "이 분류의 자산"(`lifecycle` 조각 `class.detail`) 끝에 있다(03-decisions 13-45).
 */
export function ClassEdit({ row, rows, preview, base, canManage, canDelete, securityOn = false }: {
  row: ClassRow; rows: ClassRow[]; preview: AssetNoPreviewDto; base: string
  canManage: boolean; canDelete: boolean
  /** 기능 `security-systems`(보안과 심사)가 켜졌는가 — 꺼지면 "보안시스템" 체크가 없다(13-314 · 리뷰 R-266) */
  securityOn?: boolean
}) {
  const router = useRouter()
  const n = row.node
  const leaf = n.children.length === 0
  const [name, setName] = useState(n.name)
  const [code, setCode] = useState(n.code)
  const [life, setLife] = useState(n.usefulLifeYears === null ? '' : String(n.usefulLifeYears))
  const [media, setMedia] = useState(n.removableMedia)
  const [security, setSecurity] = useState(n.securitySystem)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [moving, setMoving] = useState(false)
  const { ask, dialog } = useConfirm()

  async function run(steps: () => Promise<Sent>, done?: string) {
    setBusy(true); setError(''); setNotice('')
    const out = await steps()
    setBusy(false)
    if (!out.ok) { setError(out.message); return false }
    if (done) setNotice(done)
    formSaved()
    router.refresh()
    return true
  }

  function save(e: React.FormEvent) {
    e.preventDefault()
    const usefulLifeYears = life.trim() === '' ? null : Number(life)
    void run(() => call(`/api/classification/classes/${n.id}`, 'PATCH', { version: n.version, name, code, usefulLifeYears, removableMedia: media, ...(securityOn ? { securitySystem: security } : {}) }), ko.saved)
  }

  /** 형제와 order 를 맞바꾼다. version 을 각각 넘기므로 남이 먼저 고쳤으면 막힌다. */
  function swap(delta: -1 | 1) {
    const other = row.siblings[row.index + delta]
    if (!other) return
    void run(async () => {
      const first = await call(`/api/classification/classes/${n.id}`, 'PATCH', { version: n.version, order: other.order })
      if (!first.ok) return first
      return call(`/api/classification/classes/${other.id}`, 'PATCH', { version: other.version, order: n.order })
    })
  }

  // 속성 정의가 있으면 서버가 409 와 영향 줄을 돌려주고 확인 창을 연다(confirm-0101, 리뷰 R-389)
  async function remove() {
    const url = `/api/classification/classes/${n.id}`
    let cancelled = false
    const ok = await run(async () => {
      const res = await sendWithConfirm(
        (confirmed) => fetch(withConfirm(url, confirmed), { method: 'DELETE' }),
        (lines) => ask({ title: ko.classDeleteTitle(n.name), lines, action: ko.remove, danger: true, returnFocus: classMoreButtonId(n.id) }),
      )
      if (!res) { cancelled = true; return { ok: true as const, data: null } }
      if (res.ok) return { ok: true as const, data: null }
      const j = await res.json().catch(() => ({ message: ko.failed }))
      return { ok: false as const, message: (j.message as string | undefined) ?? ko.failed }
    })
    if (ok && !cancelled) router.push(base)
  }

  const more: MoreItem[] = [
    { label: ko.up, onSelect: () => swap(-1), disabled: busy || row.index === 0 },
    { label: ko.down, onSelect: () => swap(1), disabled: busy || row.index === row.siblings.length - 1 },
    ...(canDelete ? [{ label: ko.remove, onSelect: () => void remove(), danger: true, disabled: busy }] : []),
  ]
  const parentPath = row.path.slice(0, -1)
  // 비웠을 때 물려받을 값 — 가까운 상위부터(02-data-model, 하위가 이긴다)
  const inherited = row.ancestors.map((a) => a.usefulLifeYears).reduce<number | null>((got, v) => v ?? got, null)
  // 보조저장매체 표시는 위에서 켜면 하위가 물려받는다(13-255) — 그때 이 칸은 켜진 채 잠긴다
  const mediaInherited = row.ancestors.some((a) => a.removableMedia)
  const securityInherited = row.ancestors.some((a) => a.securitySystem)

  return (
    <>
      {dialog}
      <form className="side-card class-edit" onSubmit={save} aria-label={`${n.name} ${ko.classEditTitle}`}>
        <FormGuard />
        <div className="side-card__head">
          <div className="class-edit__title">
            <h2>{n.name}</h2>
            <p className="class-edit__path">{row.path.join(' › ')}</p>
          </div>
          <div className="class-edit__tags">
            <span className="tag">{ko.levelTags[n.level]}</span>
            {leaf && <span className="tag">{ko.leafTag}</span>}
            {canManage && <MoreMenu items={more} label={`${n.name} ${ko.classMore}`} buttonId={classMoreButtonId(n.id)} />}
            <Link className="side-card__close" href={base} scroll={false} data-leave-ok aria-label={ko.cancel}>×</Link>
          </div>
        </div>
        <div className="class-edit__grid">
          <div>
            <label htmlFor="class-edit-name">{ko.className}</label>
            <input id="class-edit-name" value={name} maxLength={60} required disabled={!canManage}
              onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <label htmlFor="class-edit-code">{ko.classCode}</label>
            <input id="class-edit-code" value={code} required disabled={!canManage} pattern="[A-Za-z]{2,4}"
              aria-describedby="class-edit-code-help" onChange={(e) => setCode(e.target.value.toUpperCase())} />
            <p id="class-edit-code-help" className="class-edit__help">{ko.classCodeHelp}</p>
          </div>
          <div>
            <label htmlFor="class-edit-life">{ko.lifeYears}</label>
            <input id="class-edit-life" type="text" inputMode="numeric" pattern="[1-9]|1[0-9]|20" maxLength={2} value={life}
              disabled={!canManage} aria-describedby="class-edit-life-help" onChange={(e) => setLife(e.target.value)} />
            <p id="class-edit-life-help" className="class-edit__help">
              {inherited === null ? ko.lifeNone : ko.lifeInherit(inherited)}
            </p>
          </div>
          <div className="class-edit__wide">
            <label className="class-edit__check">
              <input type="checkbox" checked={media || mediaInherited} disabled={!canManage || mediaInherited}
                aria-describedby={mediaInherited ? 'class-edit-media-help' : undefined} onChange={(e) => setMedia(e.target.checked)} />
              {ko.removableMedia}
            </label>
            {mediaInherited && <p id="class-edit-media-help" className="class-edit__help">{ko.removableInherited}</p>}
          </div>
          {securityOn && (
            <div className="class-edit__wide">
              <label className="class-edit__check" title={ko.securitySystemTitle}>
                <input type="checkbox" checked={security || securityInherited} disabled={!canManage || securityInherited}
                  aria-describedby={securityInherited ? 'class-edit-security-help' : undefined} onChange={(e) => setSecurity(e.target.checked)} />
                {ko.securitySystem}
              </label>
              {securityInherited && <p id="class-edit-security-help" className="class-edit__help">{ko.removableInherited}</p>}
            </div>
          )}
          <div className="class-edit__wide">
            <p className="class-edit__label">{ko.parentLabel}</p>
            <p className="class-edit__parent">
              <span>{parentPath.length === 0 ? ko.parentNone : parentPath.join(' › ')}</span>
              {canManage && (
                <button type="button" className="btn" disabled={busy || moving} onClick={() => { setMoving(true); setNotice('') }}>
                  {ko.move}
                </button>
              )}
            </p>
          </div>
        </div>
        {leaf && <NextNo preview={preview} code={code} />}
        {notice && <p className="classification__notice" role="status">{notice}</p>}
        {error && <p className="classification__error" role="alert">{error}</p>}
        {canManage && (
          <div className="side-card__actions">
            <Link className="btn" href={base} scroll={false} data-leave-ok>{ko.cancel}</Link>
            <button type="submit" className="btn btn--primary" disabled={busy}>{ko.save}</button>
          </div>
        )}
      </form>

      {canManage && moving && (
        <ClassMove node={n} rows={rows} onClose={() => setMoving(false)}
          onMoved={() => { setMoving(false); setNotice(ko.moveDone) }} />
      )}

      {canManage && (
        <section className="class-warn" aria-labelledby="class-warn-title">
          <h3 id="class-warn-title">{ko.warnTitle}</h3>
          <ul>{ko.warnLines.map((l) => <li key={l}>{l}</li>)}</ul>
        </section>
      )}
    </>
  )
}

/** 새 분류(우측, 머리의 "분류 추가" 가 `?new=1` 로 연다 — S-2). 만들면 그 분류를 고른 채로 돌아간다. */
export function ClassAdd({ rows, preview, base }: { rows: ClassRow[]; preview: AssetNoPreviewDto; base: string }) {
  const router = useRouter()
  const [parentId, setParentId] = useState('')
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // 자산이 있는 분류를 상위로 고르면 바로 이유와 세분화 순서를 보이고 [추가]를 잠근다(03-flows 20 "하위 분류를 추가할 때", 리뷰 R-425).
  // 서버가 같은 문장으로 다시 확인한다 — 이 안내는 이름 · 코드를 다 입력한 뒤에 거절되는 것을 막는다.
  const parent = rows.find(({ node }) => node.id === parentId)?.node
  const held = parent && parent.ownAssets.total > 0 ? ko.classHasAssets('add', parent.name, parent.ownAssets) : ''

  async function add(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError('')
    const out = await call('/api/classification/classes', 'POST', { parentId: parentId || null, name, code })
    setBusy(false)
    if (!out.ok) { setError(out.message); return }
    router.push(`${base}?class=${(out.data as ClassDto).id}`)
    router.refresh()
  }

  return (
    <form className="side-card class-edit" onSubmit={add} aria-label={ko.classNewTitle}>
      <FormGuard />
      <div className="side-card__head">
        <h2>{ko.classNewTitle}</h2>
        <Link className="side-card__close" href={base} scroll={false} data-leave-ok aria-label={ko.cancel}>×</Link>
      </div>
      <div className="class-edit__grid">
        <div>
          <label htmlFor="class-new-name">{ko.className}</label>
          <input id="class-new-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} />
        </div>
        <div>
          <label htmlFor="class-new-parent">{ko.parentLabel}</label>
          <select id="class-new-parent" value={parentId} onChange={(e) => { setParentId(e.target.value); setError('') }}
            aria-invalid={held ? true : undefined} aria-describedby={held ? 'class-new-parent-held' : undefined}>
            <option value="">{ko.parentRoot}</option>
            {rows
              .filter(({ node }) => node.level < 3)
              .map(({ node, depth }) => (
                <option key={node.id} value={node.id}>{' '.repeat(depth * 2)}{node.name}</option>
              ))}
          </select>
        </div>
        <div>
          <label htmlFor="class-new-code">{ko.classCode}</label>
          <input id="class-new-code" value={code} required pattern="[A-Za-z]{2,4}" placeholder="NB"
            aria-describedby="class-new-code-help" onChange={(e) => setCode(e.target.value.toUpperCase())} />
          <p id="class-new-code-help" className="class-edit__help">{ko.classCodeHelp}</p>
        </div>
      </div>
      {/* 새 분류는 만들 때 말단이다 */}
      <NextNo preview={preview} code={code} />
      {held && <p id="class-new-parent-held" className="classification__error" role="alert">{held}</p>}
      {error && <p className="classification__error" role="alert">{error}</p>}
      <div className="side-card__actions">
        <Link className="btn" href={base} scroll={false} data-leave-ok>{ko.cancel}</Link>
        <button type="submit" className="btn btn--primary" disabled={busy || held !== ''}>{ko.add}</button>
      </div>
    </form>
  )
}

/** 분류 머리의 ⋯ 단추 id — 삭제 확인 창을 닫으면 포커스를 여기로 돌려준다 */
const classMoreButtonId = (id: string) => `class-more-${id}`
