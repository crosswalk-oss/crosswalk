import type { MaterialInfo } from '@/core/data'
import { CHUNK_BYTES, MAX_BYTES, PDF, PPTX, planUpload, slug, typeOf } from './upload'

const f = (name: string, size = 1000) => ({ name, size })
const m = (id: number, name: string, contentType: string, sort: number, title = ''): MaterialInfo => ({ id, name, title, contentType, bytes: 10, chunks: 1, sort, meta: '{}', uploadedAt: '' })
const NAME_OK = /^[a-z0-9][a-z0-9/_-]{0,79}$/ // the API's rule (src/server/api.ts)

describe('uploading reference materials from the browser', () => {
  test('a file is taken by its extension, whatever case; anything else is not', () => {
    expect(typeOf('Overview.MP4')).toBe('video/mp4')
    expect(typeOf('slide-01.jpeg')).toBe('image/jpeg')
    expect(typeOf('Summary.pptx')).toBe(PPTX)
    expect(typeOf('one pager.pdf')).toBe(PDF)
    for (const bad of ['page.html', 'run.exe', 'notes.txt', 'archive.zip', 'noextension', 'old.ppt']) expect(typeOf(bad)).toBeNull()
  })

  test('a title becomes a name the API accepts', () => {
    expect(slug('Executive summary (v2): Q2 2027!')).toBe('executive-summary-v2-q2-2027')
    expect(slug('  Résumé — décision  ')).toBe('resume-decision')
    expect(slug('x'.repeat(200)).length).toBe(60)
    expect(slug('!!!')).toBe('')
  })

  test('one video goes up under the title; a second upload under the same title replaces it and keeps its place', () => {
    const first = planUpload('Overview video', [f('cut1.mp4')], [])
    expect(first.problems).toEqual([])
    expect(first.items.map((x) => [x.name, x.contentType, x.sort, x.meta])).toEqual([['overview-video', 'video/mp4', 100, { fileName: 'cut1.mp4' }]])
    const again = planUpload('Overview video', [f('cut2.mp4')], [m(1, 'overview-video', 'video/mp4', 0, 'Overview'), m(2, 'deck/01', 'image/png', 101, 'Deck')])
    expect(again.items[0]).toMatchObject({ name: 'overview-video', sort: 0 })
    expect(again.summary[0]).toContain('Replaces the video')
  })

  test('images become one deck in file-name order, with the PowerPoint as its download', () => {
    const p = planUpload('Business case', [f('slide-10.png'), f('slide-2.png'), f('Business_case.pptx'), f('slide-1.png')], [m(1, 'old/01', 'image/png', 201, 'Old')])
    expect(p.problems).toEqual([])
    expect(p.items.map((x) => [x.file.name, x.name, x.sort])).toEqual([
      ['slide-1.png', 'business-case/01', 301], ['slide-2.png', 'business-case/02', 302], ['slide-10.png', 'business-case/03', 303], ['Business_case.pptx', 'business-case/powerpoint', 399]])
    expect(p.items[3].meta).toEqual({ fileName: 'Business_case.pptx' })
    expect(p.remove).toEqual([])
    for (const x of p.items) expect(x.name).toMatch(NAME_OK)
  })

  test('a shorter deck put over a longer one removes the slides left over, and only those', () => {
    const existing = [m(1, 'deck/01', 'image/png', 101, 'Deck'), m(2, 'deck/02', 'image/png', 102, 'Deck'), m(3, 'deck/03', 'image/png', 103, 'Deck'), m(4, 'deck/powerpoint', PPTX, 199, 'Deck'), m(5, 'other/01', 'image/png', 201, 'Other')]
    const p = planUpload('Deck', [f('a.png'), f('b.png')], existing, 'deck')
    expect(p.items.map((x) => [x.name, x.sort])).toEqual([['deck/01', 101], ['deck/02', 102]])
    expect(p.remove).toEqual(['deck/03'])
    expect(p.summary[0]).toContain('Replaces the 3 slides')
  })

  test('a PowerPoint alone replaces a deck\'s download without touching its slides', () => {
    const existing = [m(1, 'exec/01', 'image/png', 201, 'Executive summary'), m(4, 'exec/powerpoint', PPTX, 299, 'Executive summary')]
    const p = planUpload('Executive summary', [f('Exec_v2.pptx')], existing, 'exec')
    expect(p.items.map((x) => [x.name, x.sort])).toEqual([['exec/powerpoint', 299]])
    expect(p.remove).toEqual([])
    expect(p.summary[0]).toContain("the deck's PowerPoint download")
    expect(planUpload('Fresh', [f('Fresh.pptx')], existing).summary[0]).toContain('no slide viewer')
  })

  test('PDF, Word and Excel files are listed files named after themselves; same names do not collide', () => {
    const p = planUpload('One pager', [f('One Pager.pdf'), f('one-pager.PDF'), f('Costs.xlsx'), f('Notes.docx')], [])
    expect(p.problems).toEqual([])
    expect(p.items.map((x) => x.name).sort()).toEqual(['one-pager/costs-xlsx', 'one-pager/notes-docx', 'one-pager/one-pager-pdf', 'one-pager/one-pager-pdf-2'])
    for (const x of p.items) { expect(x.name).toMatch(NAME_OK); expect(x.meta).toEqual({ fileName: x.file.name }) }
  })

  test('nothing is planned while something is wrong, and the reason is said plainly', () => {
    expect(planUpload('', [f('a.pdf')], []).problems[0]).toContain('title')
    expect(planUpload('!!!', [f('a.pdf')], []).problems[0]).toContain('title')
    expect(planUpload('T', [], []).problems[0]).toContain('Choose at least one file')
    expect(planUpload('T', [f('a.html')], []).problems[0]).toContain("isn't taken")
    expect(planUpload('T', [f('empty.pdf', 0)], []).problems[0]).toContain('empty')
    expect(planUpload('T', [f('big.mp4', MAX_BYTES + 1)], []).problems[0]).toContain('limit')
    expect(planUpload('T', [f('a.mp4'), f('b.mp4')], []).problems[0]).toContain('one video at a time')
    expect(planUpload('T', [f('a.pptx'), f('b.pptx')], []).problems[0]).toContain('one PowerPoint at a time')
    for (const p of [planUpload('', [f('a.pdf')], []), planUpload('T', [f('a.html'), f('ok.pdf')], [])]) expect(p.items).toEqual([])
    expect(planUpload('T', [f('edge.mp4', MAX_BYTES)], []).problems).toEqual([]) // exactly at the limit is fine
    expect(MAX_BYTES).toBe(CHUNK_BYTES * 80)
  })
})
