// Data-access interface (AGENT_RULES rule 17). ALL persistence goes through an implementation of this
// interface; nothing else in the app touches storage or the network for data.
//
// The shared implementation (./server.ts) talks to the app's own API, which keeps the data in Postgres:
// a starting snapshot plus an append-only log of changes. When no API answers (the standalone HTML file,
// a static host, local dev without the API), the app runs in memory and says so; nothing is saved.
//
// Only small UI preferences (last tab, the persona you are acting as, the edit passcode) stay in the browser.

export interface RemoteChange { seq: number; actor: string; summary: string; patches: string }
export interface RemoteState { generation: number | null; snapshotGz: string | null; snapshotSeq: number; changes: RemoteChange[]; head: number }
export type CommitResult = 'ok' | 'conflict' | 'unauthorized' | 'error'
/** A private material (a video, a slide image) kept in the database and returned only with the passcode. */
export interface MaterialInfo { id: number; name: string; title: string; contentType: string; bytes: number; chunks: number; sort: number; meta: string; uploadedAt: string }

export interface DataAccess {
  readonly kind: 'shared'
  /** null when no API is reachable. */
  health(): Promise<{ editable: boolean } | null>
  /** True when the passcode is accepted for edits. */
  auth(passcode: string): Promise<boolean>
  loadState(schemaVersion: number): Promise<RemoteState>
  changesSince(schemaVersion: number, generation: number, after: number): Promise<{ reset: true } | { reset: false; changes: RemoteChange[]; head: number }>
  appendChange(passcode: string, c: { generation: number; seq: number; actor: string; summary: string; patches: unknown[] }): Promise<CommitResult>
  addSnapshot(passcode: string, generation: number, seq: number, stateGz: string): Promise<boolean>
  /** Start a new generation from a full snapshot (first edit, or "Reset demo data"). Returns its id. */
  startGeneration(passcode: string, schemaVersion: number, reason: string, actor: string, stateGz: string): Promise<number | null>
  /** Private materials; null when the passcode is refused or the API can't be reached. */
  listMaterials(passcode: string): Promise<MaterialInfo[] | null>
  /** One chunk of a material's bytes. */
  materialChunk(passcode: string, id: number, idx: number): Promise<ArrayBuffer | null>
  /** Start uploading a private material. Returns its id, or null when it is refused or the API can't be reached. */
  startMaterial(passcode: string, m: { name: string; title: string; contentType: string; bytes: number; chunks: number; sort: number; meta: Record<string, unknown>; actor: string }): Promise<number | null>
  /** Send one chunk as base64. Returns whether the upload is now complete, or null when the chunk was not stored. */
  addMaterialChunk(passcode: string, id: number, idx: number, dataB64: string): Promise<boolean | null>
  /** Remove every upload with this name for good. Returns how many were removed, or null when it failed. */
  deleteMaterial(passcode: string, name: string): Promise<number | null>
  /** Small per-user UI preferences (last tab, filters, passcode). Raw string values, kept in this browser. */
  getPref(key: string): string | null
  setPref(key: string, value: string): void
  removePref(key: string): void
}
