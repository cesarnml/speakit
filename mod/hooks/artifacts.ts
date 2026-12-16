// A small typed client for Claude's artifact tools (the `claude-artifacts` MCP server), used by
// SpeakIt Panel. Each tool answers text blocks: a JSON summary first and, for database reads, the
// documents one JSON object per line inside an <untrusted-document-…> tag.

export const ARTIFACTS = 'claude-artifacts'

type McpResult = { content?: readonly unknown[]; isError?: boolean }

// The slice of `$` this module needs, so it can be tested with a fake.
export type McpHost = {
  mcp: { call: (server: string, tool: string, args?: Record<string, unknown>) => Promise<McpResult> }
}

/** The server refused, failed, could not be reached, or answered in a shape this client cannot read. */
export class ArtifactsError extends Error {
  code?: string
  constructor(message: string, code?: string) {
    super(message)
    this.code = code
  }
}

const texts = (r: McpResult): string[] =>
  (r.content ?? []).flatMap(c => {
    const t = (c as { type?: unknown; text?: unknown } | null)?.text
    return typeof t === 'string' ? [t] : []
  })

function parseObject(text: string): Record<string, unknown> | undefined {
  try {
    const v: unknown = JSON.parse(text)
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined
  } catch {
    return undefined
  }
}

/**
 * Splits an answer into its summary (the first block that is a JSON object) and the documents
 * inside its untrusted-document tag, one per line. Throws ArtifactsError for an error answer.
 */
export function parseAnswer(r: McpResult): { summary: Record<string, unknown>; docs: Record<string, unknown>[] } {
  const blocks = texts(r)
  const all = blocks.join('\n')
  if (r.isError === true) {
    const error = parseObject(all)?.error as { code?: unknown; message?: unknown } | undefined
    const code = typeof error?.code === 'string' ? error.code : undefined
    throw new ArtifactsError(typeof error?.message === 'string' ? error.message : all.slice(0, 300), code)
  }
  const summary = blocks.map(parseObject).find(s => s !== undefined)
  if (summary === undefined) throw new ArtifactsError(`unreadable answer: ${all.slice(0, 200)}`)
  const docs: Record<string, unknown>[] = []
  const tagged = all.match(/<(untrusted-document-[\w-]+)>([\s\S]*?)<\/\1>/)
  for (const line of (tagged?.[2] ?? '').split('\n')) {
    if (line.trim() === '') continue
    const doc = parseObject(line)
    if (doc === undefined) throw new ArtifactsError(`unreadable document: ${line.slice(0, 200)}`)
    docs.push(doc)
  }
  return { summary, docs }
}

async function call(h: McpHost, tool: string, args: Record<string, unknown>): Promise<McpResult> {
  try {
    return await h.mcp.call(ARTIFACTS, tool, args)
  } catch (err) {
    throw new ArtifactsError(String(err), 'unavailable')
  }
}

const str = (v: unknown) => (typeof v === 'string' ? v : undefined)
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)

function need(v: string | undefined, what: string): string {
  if (v === undefined) throw new ArtifactsError(`answer has no ${what}`)
  return v
}

export async function dbGet(
  h: McpHost,
  slug: string,
  path: string,
): Promise<{ exists: boolean; version?: number; data?: Record<string, unknown> }> {
  const { summary, docs } = parseAnswer(await call(h, 'db_get', { slug, path }))
  if (summary.exists !== true) return { exists: false }
  return { exists: true, version: num(summary.version), data: docs[0] ?? {} }
}

export async function dbList(
  h: McpHost,
  slug: string,
  collection: string,
): Promise<{ id: string; version: number; data: Record<string, unknown> }[]> {
  const found: { id: string; version: number; data: Record<string, unknown> }[] = []
  let cursor: string | undefined
  // A few pages at most: SpeakIt keeps these collections to a handful of documents.
  for (let page = 0; page < 5; page++) {
    const { summary, docs } = parseAnswer(await call(h, 'db_list', cursor ? { slug, collection, cursor } : { slug, collection }))
    for (const d of docs) {
      const id = str(d.id)
      const version = num(d.version)
      const data = d.data
      if (id === undefined || version === undefined || typeof data !== 'object' || data === null) continue
      found.push({ id, version, data: data as Record<string, unknown> })
    }
    cursor = str(summary.nextCursor)
    if (!cursor) break
  }
  return found
}

/** Writes a new document. A document already at `path` makes the server refuse (version_mismatch). */
export async function dbCreate(h: McpHost, slug: string, path: string, data: Record<string, unknown>): Promise<void> {
  parseAnswer(await call(h, 'db_write', { slug, ops: [{ op: 'set', path, data }] }))
}

export async function dbDelete(h: McpHost, slug: string, path: string, version: number): Promise<void> {
  parseAnswer(await call(h, 'db_write', { slug, ops: [{ op: 'delete', path, ifVersion: version }] }))
}

export async function findArtifacts(
  h: McpHost,
  query: string,
): Promise<{ slug: string; title: string; mine: boolean; version?: string; updatedAt?: string; url?: string }[]> {
  const { summary } = parseAnswer(await call(h, 'list_artifacts', { query }))
  const list = Array.isArray(summary.artifacts) ? (summary.artifacts as unknown[]) : []
  return list.flatMap(item => {
    const a = (item ?? {}) as Record<string, unknown>
    const slug = str(a.slug)
    if (slug === undefined || a.soft_deleted === true) return []
    return [{ slug, title: str(a.title) ?? '', mine: a.rel === 'mine', version: str(a.version), updatedAt: str(a.updated_at), url: str(a.url) }]
  })
}

/** The artifact's live version, title and link; undefined when it is gone or deleted. */
export async function getArtifact(h: McpHost, slug: string): Promise<{ version: string; title: string; url: string } | undefined> {
  const r = await call(h, 'get_artifact', { slug })
  if (r.isError === true && /not found/i.test(texts(r).join('\n'))) return undefined
  const { summary } = parseAnswer(r)
  if (summary.soft_deleted === true) return undefined
  return { version: need(str(summary.version), 'version'), title: str(summary.title) ?? '', url: str(summary.url) ?? '' }
}

export async function publishPage(
  h: McpHost,
  page: { content: string; title?: string; icon?: string; slug?: string; baseVersion?: string },
): Promise<{ slug: string; version: string; url: string }> {
  const args: Record<string, unknown> = { content: page.content }
  if (page.title !== undefined) args.title = page.title
  if (page.icon !== undefined) args.icon = page.icon
  if (page.slug !== undefined) args.slug = page.slug
  if (page.baseVersion !== undefined) args.base_version = page.baseVersion
  const { summary } = parseAnswer(await call(h, 'publish_version', args))
  return { slug: need(str(summary.slug), 'slug'), version: need(str(summary.version), 'version'), url: str(summary.url) ?? '' }
}

const owner = (path: string) => ({ path, read: 'owner', write: 'owner' })

/** Declares the voice and the panel's database, readable and writable by the owner alone. */
export async function declarePanel(h: McpHost, slug: string, baseVersion: string): Promise<{ version: string }> {
  const capabilities = { tts: {}, db: { rules: [owner('replies'), owner('commands'), owner('panel'), owner('reading')] } }
  const { summary } = parseAnswer(await call(h, 'declare_capabilities', { slug, base_version: baseVersion, capabilities }))
  return { version: need(str(summary.version), 'version') }
}
