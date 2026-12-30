import { renderToString } from 'react-dom/server'
const mem: Record<string, string> = {}
;(globalThis as any).localStorage = { getItem: (k: string) => mem[k] ?? null, setItem: (k: string, v: string) => { mem[k] = v }, removeItem: (k: string) => { delete mem[k] } }
import ReferenceMaterials, { UploadLocked } from './ReferenceMaterials'
import Admin from './Admin'

describe('Configuration → Reference materials', () => {
  test('with no hosted demo behind it (the offline copy), it shows a note and no way to upload', () => {
    const html = renderToString(<ReferenceMaterials onUnlock={() => {}} />)
    expect(html).toContain('not part of this copy')
    expect(html).not.toMatch(/type="file"|Enter passcode|Upload a file/)
  })
  test('on the hosted demo without the passcode, it shows only the prompt', () => {
    const html = renderToString(<UploadLocked shared editable onUnlock={() => {}} />)
    expect(html).toContain('Enter passcode')
    expect(html).toContain('Nothing is listed until it is entered')
    expect(html).not.toMatch(/type="file"|Upload a file/)
  })
  test('the tab is not listed in Configuration until the passcode is in', () => {
    expect(renderToString(<Admin />)).not.toContain('Reference materials')
  })
})
