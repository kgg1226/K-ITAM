'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { MAX_LEVEL, NO_PERMS, type Area, type Level, type Perms } from '@/core/domain/auth/ctx'
import type { GroupDto, GroupImpactDto } from '@/core/app/access/admin'
import { AREA_HELP, AREA_LABEL, AREA_SECTIONS, LEVEL_LABEL, adminText as t } from '@/core/locales/ko'
import { LevelSeg } from './level-seg'

async function send(url: string, method: string, body: unknown): Promise<{ ok: true; json: unknown } | { ok: false; message: string }> {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  if (!res.ok) {
    const j = (await res.json().catch(() => null)) as { message?: string } | null
    return { ok: false, message: j?.message ?? t.failed }
  }
  return { ok: true, json: res.status === 204 ? null : await res.json().catch(() => null) }
}

/**
 * 권한 그룹 오른쪽(시안 SuperAdminGroups). 저장하지 않은 줄은 노란색. **저장 전 확인**에서 소속 인원마다 바뀌는 것을
 * 보인다(03-flows 22). 소속 인원이 있는 그룹은 지울 수 없다.
 */
export function GroupEditor({
  locale, group, accounts,
}: {
  locale: string
  /** 비어 있으면 새 그룹 */
  group: GroupDto | null
  accounts: { userId: string; name: string }[]
}) {
  const router = useRouter()
  const start: Perms = group?.levels ?? NO_PERMS
  const [id, setId] = useState<string | null>(group?.id ?? null)
  const [name, setName] = useState(group?.name ?? '')
  const [description, setDescription] = useState(group?.description ?? '')
  const [levels, setLevels] = useState<Perms>(start)
  const [base, setBase] = useState<Perms>(start)
  const [members, setMembers] = useState(group?.members ?? [])
  const [reason, setReason] = useState('')
  const [adding, setAdding] = useState('')
  const [impact, setImpact] = useState<GroupImpactDto[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const addable = accounts.filter((a) => !members.some((m) => m.userId === a.userId))

  function pick(a: Area, lv: Level) {
    setImpact(null)
    setLevels((p) => ({ ...p, [a]: lv }))
  }

  async function preview() {
    setBusy(true)
    setError('')
    const r = await send('/api/admin/groups/preview', 'POST', { id, levels, memberIds: members.map((m) => m.userId) })
    setBusy(false)
    if (!r.ok) return setError(r.message)
    setImpact(r.json as GroupImpactDto[])
  }

  async function save() {
    setBusy(true)
    setError('')
    const r = await send('/api/admin/groups', 'POST', {
      id, version: id && group?.id === id ? group.version : undefined, name, description: description || null,
      levels, memberIds: members.map((m) => m.userId), reason,
    })
    setBusy(false)
    if (!r.ok) return setError(r.message)
    const saved = (r.json as { id: string }).id
    router.push(`/${locale}/admin/groups?group=${saved}`)
    router.refresh()
  }

  async function remove() {
    if (!group || !window.confirm(t.removeConfirm(group.name))) return
    setBusy(true)
    const r = await send('/api/admin/groups', 'DELETE', { id: group.id, reason })
    setBusy(false)
    if (!r.ok) return setError(r.message)
    router.push(`/${locale}/admin/groups`)
    router.refresh()
  }

  /** 그룹 복제 — 같은 단계로 새 그룹을 만든다. 인원은 옮기지 않는다. */
  function copy() {
    setId(null)
    setName(t.copyName(name))
    setBase(NO_PERMS)
    setMembers([])
    setImpact(null)
  }

  const changed = impact?.filter((x) => x.before !== x.after) ?? []
  const people = new Set(changed.map((x) => x.userId)).size

  return (
    <div className="admin__editor">
      <section className="card">
        <div className="admin__pair">
          <label className="admin__field">
            <span>{t.groupName}</span>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required />
          </label>
          <label className="admin__field">
            <span>{t.groupDesc}</span>
            <input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} />
          </label>
        </div>
        <div className="admin__line">
          <span className="admin__key">{t.members}</span>
          <div className="admin__chips">
            {members.map((m) => (
              <span key={m.userId} className="admin__chip">
                {m.name}
                <button type="button" aria-label={t.removeMember(m.name)} onClick={() => { setImpact(null); setMembers((ms) => ms.filter((x) => x.userId !== m.userId)) }}>✕</button>
              </span>
            ))}
            {addable.length > 0 && (
              <select
                className="admin__add"
                aria-label={t.addMember}
                value={adding}
                onChange={(e) => {
                  const a = accounts.find((x) => x.userId === e.target.value)
                  if (a) { setImpact(null); setMembers((ms) => [...ms, a]) }
                  setAdding('')
                }}
              >
                <option value="">{t.addMember}</option>
                {addable.map((a) => <option key={a.userId} value={a.userId}>{a.name}</option>)}
              </select>
            )}
          </div>
        </div>
      </section>

      <section className="card admin__areas">
        <h2>{t.groupPerms} <span className="form-help">{t.groupPermsHelp}</span></h2>
        <div className="table-scroll">
          <table className="admin__table">
            <thead><tr><th>{t.colArea}</th><th>{t.colLevel}</th></tr></thead>
            {AREA_SECTIONS.map((sec) => (
              <tbody key={sec.label}>
                <tr className="admin__sec"><th colSpan={2} scope="colgroup">{sec.label}</th></tr>
                {sec.areas.map((a) => (
                  <tr key={a} className={levels[a] !== base[a] ? 'admin__dirty' : undefined}>
                    <th scope="row">{AREA_LABEL[a]}{AREA_HELP[a] && <span className="admin__help">{AREA_HELP[a]}</span>}</th>
                    <td><LevelSeg label={AREA_LABEL[a]} value={levels[a]} max={MAX_LEVEL[a]} onChange={(lv) => pick(a, lv)} /></td>
                  </tr>
                ))}
              </tbody>
            ))}
            <tbody>
              <tr className="admin__sec"><th colSpan={2} scope="colgroup">{t.superOnly}</th></tr>
              <tr>
                <th scope="row">{t.permAdmin}<span className="admin__help">{t.permAdminHelp}</span></th>
                <td><span className="tag tag--quiet">{t.cannotAssign}</span></td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="card admin__save">
        <div className="admin__list-head">
          <h2>{t.preview}</h2>
          <button type="button" className="btn btn--sm" disabled={busy} onClick={preview}>{t.previewDo}</button>
        </div>
        {impact && (
          impact.length === 0 ? <p className="form-help">{t.previewNone}</p> : (
            <>
              <p>{t.previewCount(people)}</p>
              <div className="table-scroll">
                <table className="admin__table">
                  <thead><tr><th>{t.colName}</th><th>{t.colArea}</th><th>{t.colBefore}</th><th>{t.colAfter}</th></tr></thead>
                  <tbody>
                    {impact.map((x) => (
                      <tr key={`${x.userId}-${x.area}`}>
                        <td>{x.name}</td>
                        <td>{AREA_LABEL[x.area]}</td>
                        <td>{LEVEL_LABEL[x.before]}{x.via ? ` (${x.via})` : ''}</td>
                        <td>{x.before === x.after ? <span className="empty">{t.noChange}</span> : <b>{LEVEL_LABEL[x.after]}</b>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )
        )}
        <label className="admin__field">
          <span>{t.reason} <small className="admin__field-tail">{t.reasonKeep}</small></span>
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t.reasonGroupPlaceholder} maxLength={200} aria-required="true" />
        </label>
        {error && <p className="field-error" role="alert">{error}</p>}
        <div className="admin__actions admin__actions--split">
          <div>
            {group && <button type="button" className="btn btn--sm" disabled={busy} onClick={copy}>{t.copy}</button>}{' '}
            {group && (
              <button type="button" className="btn btn--sm btn--danger" disabled={busy || members.length > 0 || reason.trim() === ''} onClick={remove}>
                {t.remove}
              </button>
            )}{' '}
            {group && members.length > 0 && <span className="form-help">{t.removeBlocked}</span>}
          </div>
          <div>
            <button type="button" className="btn" disabled={busy} onClick={() => router.refresh()}>{t.cancel}</button>{' '}
            <button type="button" className="btn btn--primary" disabled={busy || reason.trim() === '' || name.trim() === ''} onClick={save}>{t.save}</button>
          </div>
        </div>
      </section>
    </div>
  )
}
