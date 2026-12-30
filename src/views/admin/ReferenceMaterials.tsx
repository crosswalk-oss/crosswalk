// Configuration → Reference materials: upload, replace and remove the passcode-only files shown on the Reference
// materials page. Everything here needs the edit passcode; without it nothing is listed and nothing can be sent.
// Uploads are NOT written to the audit log: that log is part of the shared demo data, which anyone can read
// without the passcode, and these files' titles are private. The database records who uploaded each file and when.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { data, prefs, type MaterialInfo } from '@/core/data'
import { useStore, useSync } from '@/core/store'
import { PASSCODE_KEY } from '@/core/sync'
import { cx, fmtDate } from '@/core/util'
import { Button, Callout, ConfirmButton, Empty, Field, Input, Panel } from '@/ui/kit'
import { toast } from '@/ui/toast'
import { arrange, fileNameOf, type Deck } from '@/views/materials/Materials'
import { ACCEPT, ACCEPT_HINT, KIND, MAX_BYTES, mb, planUpload, runUpload, type Plan, type UploadProgress } from '@/views/materials/upload'

const passcode = () => prefs.getRaw(PASSCODE_KEY) ?? ''

/** A video's length in whole seconds, read by the browser from the file itself. Undefined when it can't tell. */
function videoSeconds(file: File): Promise<number | undefined> {
  return new Promise((resolve) => {
    const v = document.createElement('video')
    const url = URL.createObjectURL(file)
    const done = (d?: number) => { URL.revokeObjectURL(url); resolve(d) }
    v.preload = 'metadata'
    v.onloadedmetadata = () => done(Number.isFinite(v.duration) && v.duration > 0 ? Math.round(v.duration) : undefined)
    v.onerror = () => done()
    setTimeout(() => done(), 4000)
    v.src = url
  })
}

/** What the tab shows without the passcode: a prompt on the hosted demo, a plain note anywhere else. */
export function UploadLocked({ shared, editable, onUnlock }: { shared: boolean; editable: boolean; onUnlock?: () => void }) {
  return (
    <div className="mx-auto max-w-xl py-6">
      <Empty title="Reference materials" action={shared && editable && onUnlock ? <Button variant="primary" onClick={onUnlock}>Enter passcode</Button> : undefined}>
        {shared ? 'Uploading files needs the passcode. Nothing is listed until it is entered.' : 'Uploading files needs the hosted demo and its passcode. It is not part of this copy.'}
      </Empty>
    </div>
  )
}

export default function ReferenceMaterials({ onUnlock }: { onUnlock?: () => void }) {
  const sync = useSync()
  const actor = useStore((s) => s.currentUserId)
  const unlocked = sync.mode === 'shared' && sync.canEdit
  const [list, setList] = useState<MaterialInfo[] | null | 'failed'>(null)
  const [title, setTitle] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [progress, setProgress] = useState<UploadProgress | null>(null)
  const [error, setError] = useState<string | null>(null)
  const picker = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => { setList((await data.listMaterials(passcode())) ?? 'failed') }, [])
  useEffect(() => { if (unlocked) void load(); else setList(null) }, [unlocked, load])

  const have = useMemo(() => (Array.isArray(list) ? list : []), [list])
  const plan = useMemo(() => planUpload(title, files, have), [title, files, have])
  const busy = progress !== null

  /** Send a plan, then show the list as it now stands. `keep` carries a replaced video's chapters over. */
  const send = async (p: Plan<File>, keep?: MaterialInfo) => {
    if (busy || !p.items.length) return false
    setError(null)
    for (const item of p.items) {
      if (!item.contentType.startsWith('video/')) continue
      let old: Record<string, unknown> = {}
      try { old = keep ? (JSON.parse(keep.meta) as Record<string, unknown>) : {} } catch { /* start clean */ }
      const duration = await videoSeconds(item.file)
      item.meta = { ...old, ...item.meta, ...(duration ? { duration } : {}) }
    }
    setProgress({ file: p.items[0].file.name, index: 0, of: p.items.length, fraction: 0 })
    const problem = await runUpload(p, passcode(), actor, setProgress)
    setProgress(null)
    await load()
    if (problem) { setError(problem); toast('Upload stopped', 'bad'); return false }
    toast(p.items.length === 1 ? `${p.items[0].file.name} uploaded` : `${p.items.length} files uploaded`)
    return true
  }
  const upload = async () => { if (await send(plan)) { setFiles([]); setTitle('') } }
  /** Put new files under something already there, keeping its title and place. */
  const replace = async (titleNow: string, key: string, picked: File[], keep?: MaterialInfo) => {
    const p = planUpload(titleNow || key, picked, have, key)
    if (p.problems.length) { setError(p.problems.join(' ')); return }
    await send(p, keep)
  }
  const remove = async (names: string[], label: string) => {
    if (busy) return
    setError(null)
    let failed = 0
    for (const n of names) if ((await data.deleteMaterial(passcode(), n)) == null) failed++
    await load()
    if (failed) { setError(`${label} could not be fully removed. Try again.`); toast('Remove failed', 'bad') } else toast(`${label} removed`, 'info')
  }

  if (!unlocked) return <UploadLocked shared={sync.mode === 'shared'} editable={sync.editable} onUnlock={onUnlock} />

  const { videos, decks, files: others } = arrange(have)
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
      <Panel title="Upload a file" subtitle="Shown on the Reference materials page, to people with the passcode only">
        <div className="flex flex-col gap-3">
          <Field label="Title" hint="What people see above the file. Files uploaded under one title belong together.">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Executive summary" maxLength={120} disabled={busy} />
          </Field>
          <div>
            <input ref={picker} type="file" multiple accept={ACCEPT} className="hidden"
              onChange={(e) => { const add = Array.from(e.target.files ?? []); if (add.length) setFiles((f) => [...f.filter((x) => !add.some((a) => a.name === x.name)), ...add]); e.target.value = '' }} />
            <Button onClick={() => picker.current?.click()} disabled={busy}>{files.length ? 'Add more files' : 'Choose files'}</Button>
            <p className="mt-1.5 text-[12px] text-muted">{ACCEPT_HINT}. Up to {mb(MAX_BYTES)} each.</p>
          </div>
          {!!files.length && (
            <ul className="rounded-md border border-line">
              {files.map((f, i) => (
                <li key={f.name} className={cx('flex items-center justify-between gap-3 px-3 py-1.5 text-[13px]', i > 0 && 'border-t border-line')}>
                  <span className="min-w-0 break-all">{f.name} <span className="text-muted">· {mb(f.size)}</span></span>
                  <button type="button" className="shrink-0 text-[12.5px] font-semibold text-link disabled:opacity-50" disabled={busy} onClick={() => setFiles((x) => x.filter((y) => y !== f))} aria-label={`Take ${f.name} off the list`}>Take off</button>
                </li>
              ))}
            </ul>
          )}
          {!!files.length && !!plan.summary.length && <ul className="list-disc pl-5 text-[12.5px] text-muted">{plan.summary.map((line) => <li key={line}>{line}</li>)}</ul>}
          {!!files.length && !!plan.problems.length && <Callout tone="warn" title="Not ready to upload"><ul className="list-disc pl-4">{plan.problems.map((line) => <li key={line}>{line}</li>)}</ul></Callout>}
          {busy && (
            <div aria-live="polite">
              <div className="mb-1 text-[12.5px] text-muted">Uploading {progress.file} ({progress.index + 1} of {progress.of}) · {Math.round(progress.fraction * 100)}%. Keep this page open.</div>
              <div className="h-1.5 overflow-hidden rounded-full bg-ink/10"><div className="h-full bg-link" style={{ width: `${Math.round(progress.fraction * 100)}%` }} /></div>
            </div>
          )}
          {error && <Callout tone="bad" title="That didn't go through">{error}</Callout>}
          <div><Button variant="primary" onClick={() => void upload()} disabled={busy || !files.length || !!plan.problems.length}>{busy ? 'Uploading…' : 'Upload'}</Button></div>
          <p className="text-[12px] text-muted">Your own reference files only. Don't upload company project data, real names or anything confidential. Uploads are not written to the audit log, because that log can be read without the passcode.</p>
        </div>
      </Panel>

      <Panel title="On the site now" subtitle={Array.isArray(list) ? `${videos.length + decks.length + others.length} item${videos.length + decks.length + others.length === 1 ? '' : 's'}` : undefined} pad={false}
        actions={<a href="#materials" className="text-[12.5px] font-semibold text-link">View the page</a>}>
        {list === null && <div className="py-8 text-center text-[13px] text-muted">Loading…</div>}
        {list === 'failed' && <div className="p-4"><Callout tone="warn" title="Couldn't load the list">The server did not return it. <button type="button" className="font-semibold text-link" onClick={() => void load()}>Try again</button></Callout></div>}
        {Array.isArray(list) && !list.length && <div className="p-4"><Empty title="Nothing uploaded yet">Files you upload appear here and on the Reference materials page.</Empty></div>}
        <ul>
          {videos.map((v) => (
            <Row key={v.id} title={v.title || v.name} detail={['Video', fileNameOf(v), mb(v.bytes), `uploaded ${fmtDate(v.uploadedAt)}`]}>
              <PickButton label="Replace video" accept=".mp4" disabled={busy} onFiles={(f) => void replace(v.title, v.name, f, v)} />
              <ConfirmButton size="sm" confirmLabel="Remove for good" onConfirm={() => void remove([v.name], v.title || v.name)}>Remove</ConfirmButton>
            </Row>
          ))}
          {decks.map((d) => (
            <Row key={d.key} title={d.title} detail={[`Deck of ${d.slides.length} slide${d.slides.length === 1 ? '' : 's'}`, d.file ? `PowerPoint ${fileNameOf(d.file)}` : 'no PowerPoint download', mb(deckBytes(d)), `uploaded ${fmtDate(d.slides[0].uploadedAt)}`]}>
              <PickButton label="Replace slides or PowerPoint" accept=".png,.jpg,.jpeg,.pptx" multiple disabled={busy} onFiles={(f) => void replace(d.title, d.key, f)} />
              <ConfirmButton size="sm" confirmLabel="Remove for good" onConfirm={() => void remove([...d.slides.map((s) => s.name), ...(d.file ? [d.file.name] : [])], d.title)}>Remove</ConfirmButton>
            </Row>
          ))}
          {others.map((f) => (
            <Row key={f.id} title={f.title || fileNameOf(f)} detail={[KIND[f.contentType] ?? 'File', fileNameOf(f), mb(f.bytes), `uploaded ${fmtDate(f.uploadedAt)}`]}>
              <ConfirmButton size="sm" confirmLabel="Remove for good" onConfirm={() => void remove([f.name], fileNameOf(f))}>Remove</ConfirmButton>
            </Row>
          ))}
        </ul>
      </Panel>
    </div>
  )
}

const deckBytes = (d: Deck) => d.slides.reduce((a, s) => a + s.bytes, 0) + (d.file?.bytes ?? 0)

function Row({ title, detail, children }: { title: string; detail: string[]; children: React.ReactNode }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line px-4 py-2.5 last:border-b-0">
      <div className="min-w-0">
        <div className="text-[13.5px] font-semibold">{title}</div>
        <div className="break-all text-[12px] text-muted">{detail.join(' · ')}</div>
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </li>
  )
}

/** Button that opens a file picker and hands back what was chosen. */
function PickButton({ label, accept, multiple, disabled, onFiles }: { label: string; accept: string; multiple?: boolean; disabled?: boolean; onFiles: (f: File[]) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <>
      <input ref={ref} type="file" accept={accept} multiple={multiple} className="hidden" onChange={(e) => { const f = Array.from(e.target.files ?? []); if (f.length) onFiles(f); e.target.value = '' }} />
      <Button size="sm" disabled={disabled} onClick={() => ref.current?.click()}>{label}</Button>
    </>
  )
}
