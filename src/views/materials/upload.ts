// Uploading private materials from the browser: which kinds of file are taken, how the chosen files become
// named materials, and sending them to the app's own API in chunks. The same rules as scripts/upload-materials.mjs.
import { data, type MaterialInfo } from '@/core/data'

export const PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
export const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
export const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
export const PDF = 'application/pdf'
/** File extension → the content type it is stored as. Anything else is refused, here and by the API. */
const BY_EXT: Record<string, string> = { mp4: 'video/mp4', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', pptx: PPTX, pdf: PDF, docx: DOCX, xlsx: XLSX }
export const EXT: Record<string, string> = { 'video/mp4': 'mp4', 'image/png': 'png', 'image/jpeg': 'jpg', [PPTX]: 'pptx', [PDF]: 'pdf', [DOCX]: 'docx', [XLSX]: 'xlsx' }
export const KIND: Record<string, string> = { 'video/mp4': 'Video', 'image/png': 'Image', 'image/jpeg': 'Image', [PPTX]: 'PowerPoint', [PDF]: 'PDF', [DOCX]: 'Word document', [XLSX]: 'Excel workbook' }
export const ACCEPT = '.mp4,.png,.jpg,.jpeg,.pptx,.pdf,.docx,.xlsx'
export const ACCEPT_HINT = 'Video (MP4), slide images (PNG or JPG), PowerPoint, PDF, Word or Excel'

export const CHUNK_BYTES = 720_000 // per chunk; base64 makes it about 960 KB on the wire
export const MAX_CHUNKS = 80 // the API's limit
export const MAX_BYTES = CHUNK_BYTES * MAX_CHUNKS
const NAME_OK = /^[a-z0-9][a-z0-9/_-]{0,79}$/

/** A file size people can read: KB under 100 KB, otherwise MB. */
export const mb = (bytes: number) => (bytes < 100_000 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1_000_000).toFixed(bytes < 10_000_000 ? 1 : 0)} MB`)
/** The content type a file is stored as, from its extension (browsers report types unevenly), or null when it isn't taken. */
export const typeOf = (fileName: string): string | null => BY_EXT[fileName.slice(fileName.lastIndexOf('.') + 1).toLowerCase()] ?? null
/** Lower-case letters, digits and hyphens: the form a material's name must take. */
export const slug = (text: string, max = 60) => text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max).replace(/-+$/, '')
/** The part of a material's name before "/": what a deck's slides and its PowerPoint share. */
export const keyOf = (name: string) => (name.includes('/') ? name.slice(0, name.indexOf('/')) : name)

export interface Picked { name: string; size: number }
export interface PlanItem<F> { file: F; name: string; title: string; contentType: string; sort: number; meta: Record<string, unknown> }
export interface Plan<F> {
  items: PlanItem<F>[]
  /** Slides left over from the deck being replaced, to delete once the new ones are in. */
  remove: string[]
  /** Why nothing can be uploaded yet. Empty when the plan is good to go. */
  problems: string[]
  /** Plain sentences saying what the upload will do. */
  summary: string[]
}

const byName = (a: Picked, b: Picked) => a.name.localeCompare(b.name, 'en', { numeric: true, sensitivity: 'base' })
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/**
 * Turn a title and the chosen files into named materials.
 *   one video             → `key`                  (plays on the Reference materials page)
 *   images                → `key/01`, `key/02` …   (one slide deck, in file-name order)
 *   a PowerPoint          → `key/powerpoint`       (the deck's download when the deck has slides, otherwise a listed file)
 *   PDF, Word, Excel      → `key/<file name>`      (listed files with a download button)
 * `key` comes from the title, or is given when files are being added to something already there.
 * Uploading under a name that exists replaces it once the new file has fully arrived.
 */
export function planUpload<F extends Picked>(title: string, files: F[], existing: MaterialInfo[], key?: string): Plan<F> {
  const t = title.trim()
  const k = key ?? slug(t)
  const problems: string[] = []
  const summary: string[] = []
  if (!t || !k) problems.push('Give it a title (letters or numbers).')
  if (!files.length) problems.push('Choose at least one file.')
  for (const f of files) {
    if (!typeOf(f.name)) problems.push(`${f.name}: this kind of file isn't taken. Use ${ACCEPT_HINT}.`)
    else if (f.size <= 0) problems.push(`${f.name} is empty.`)
    else if (f.size > MAX_BYTES) problems.push(`${f.name} is ${mb(f.size)}. The limit is ${mb(MAX_BYTES)} a file.`)
  }
  const of = (test: (type: string) => boolean) => files.filter((f) => { const ty = typeOf(f.name); return !!ty && test(ty) }).sort(byName)
  const videos = of((ty) => ty.startsWith('video/')), images = of((ty) => ty.startsWith('image/')), decks = of((ty) => ty === PPTX), docs = of((ty) => ty === PDF || ty === DOCX || ty === XLSX)
  if (videos.length > 1) problems.push('Upload one video at a time, each under its own title.')
  if (decks.length > 1) problems.push('Upload one PowerPoint at a time, each under its own title.')
  if (images.length > 99) problems.push('A deck can have up to 99 slides.')
  if (problems.length || !k) return { items: [], remove: [], problems, summary }

  const mine = existing.filter((m) => keyOf(m.name) === k)
  const nextHundred = Math.floor(Math.max(0, ...existing.map((m) => m.sort)) / 100) * 100 + 100
  const base = mine.length ? Math.floor(Math.min(...mine.map((m) => m.sort)) / 100) * 100 : nextHundred
  const items: PlanItem<F>[] = []
  const remove: string[] = []

  for (const f of videos) {
    const old = mine.find((m) => m.name === k && m.contentType.startsWith('video/'))
    items.push({ file: f, name: k, title: t, contentType: typeOf(f.name)!, sort: old?.sort ?? base, meta: { fileName: f.name } })
    summary.push(old ? `Replaces the video "${old.title || old.name}" with ${f.name} (${mb(f.size)}).` : `Adds the video ${f.name} (${mb(f.size)}).`)
  }
  const oldSlides = mine.filter((m) => m.contentType.startsWith('image/'))
  if (images.length) {
    images.forEach((f, i) => items.push({ file: f, name: `${k}/${String(i + 1).padStart(2, '0')}`, title: t, contentType: typeOf(f.name)!, sort: base + i + 1, meta: {} }))
    const names = new Set(items.map((x) => x.name))
    remove.push(...oldSlides.map((m) => m.name).filter((n) => !names.has(n)))
    summary.push(oldSlides.length ? `Replaces the ${plural(oldSlides.length, 'slide')} of "${oldSlides[0].title || k}" with ${plural(images.length, 'slide')}, in file-name order.` : `Adds a deck of ${plural(images.length, 'slide')}, in file-name order.`)
  }
  for (const f of decks) {
    const old = mine.find((m) => m.name === `${k}/powerpoint`)
    items.push({ file: f, name: `${k}/powerpoint`, title: t, contentType: PPTX, sort: base + 99, meta: { fileName: f.name } })
    const hasSlides = images.length > 0 || oldSlides.length > 0
    summary.push(`${old ? 'Replaces' : 'Adds'} ${f.name} (${mb(f.size)}) as ${hasSlides ? "the deck's PowerPoint download" : 'a file to download. It has no slide viewer unless slide images are uploaded under the same title'}.`)
  }
  const taken = new Set(items.map((x) => x.name))
  for (const f of docs) {
    const stem = slug(f.name, 40) || 'file'
    let name = `${k}/${stem}`
    for (let n = 2; taken.has(name); n++) name = `${k}/${stem}-${n}`
    taken.add(name)
    const old = mine.find((m) => m.name === name)
    items.push({ file: f, name, title: t, contentType: typeOf(f.name)!, sort: base + 99, meta: { fileName: f.name } })
    summary.push(`${old ? 'Replaces' : 'Adds'} ${f.name} (${mb(f.size)}) as a file to download.`)
  }
  const bad = items.find((x) => !NAME_OK.test(x.name))
  if (bad) return { items: [], remove: [], problems: [`${bad.file.name}: the title is too long for a file name. Shorten it.`], summary: [] }
  return { items, remove, problems, summary }
}

function toBase64(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

export interface UploadProgress { file: string; index: number; of: number; fraction: number }

/**
 * Send every planned file in chunks, then delete the slides the new deck no longer has. A chunk that fails is tried
 * once more. Stops at the first file that can't be sent; what arrived before it stays, and a half-sent file is never shown.
 * Returns null on success, or a sentence saying what went wrong.
 */
export async function runUpload(plan: Plan<File>, passcode: string, actor: string, onProgress: (p: UploadProgress) => void): Promise<string | null> {
  const total = plan.items.reduce((a, x) => a + x.file.size, 0) || 1
  let sent = 0
  for (const [index, item] of plan.items.entries()) {
    const f = item.file
    const chunks = Math.ceil(f.size / CHUNK_BYTES)
    onProgress({ file: f.name, index, of: plan.items.length, fraction: sent / total })
    const id = await data.startMaterial(passcode, { name: item.name, title: item.title, contentType: item.contentType, bytes: f.size, chunks, sort: item.sort, meta: item.meta, actor })
    if (id == null) return `${f.name} was refused by the server. Check the passcode is still entered, then try again.`
    let complete = false
    for (let i = 0; i < chunks; i++) {
      const b64 = toBase64(new Uint8Array(await f.slice(i * CHUNK_BYTES, (i + 1) * CHUNK_BYTES).arrayBuffer()))
      let r = await data.addMaterialChunk(passcode, id, i, b64)
      if (r == null) r = await data.addMaterialChunk(passcode, id, i, b64)
      if (r == null) return `${f.name} stopped part way (${Math.round(((i * CHUNK_BYTES) / f.size) * 100)}%). Nothing was replaced. Check the connection and try again.`
      complete = r
      sent += Math.min(CHUNK_BYTES, f.size - i * CHUNK_BYTES)
      onProgress({ file: f.name, index, of: plan.items.length, fraction: sent / total })
    }
    if (!complete) return `${f.name} did not finish uploading. Try again.`
  }
  for (const name of plan.remove) await data.deleteMaterial(passcode, name)
  return null
}
