import { expect, test } from 'claude-code/testing'

import {
  ArtifactsError,
  dbCreate,
  dbDelete,
  dbGet,
  dbList,
  declarePanel,
  findArtifacts,
  getArtifact,
  publishPage,
} from '../hooks/artifacts'
import type { McpHost } from '../hooks/artifacts'
import * as F from './fixtures/artifacts'

// Each test answers the claude-artifacts server with an answer it really gave (tests/fixtures).

type Call = { server: string; tool: string; args: Record<string, unknown> }

/** A host whose `mcp.call` answers each tool with a recorded answer, and keeps the calls. */
function server(answers: Record<string, unknown>) {
  const calls: Call[] = []
  const h: McpHost = {
    mcp: {
      call: async (server, tool, args = {}) => {
        calls.push({ server, tool, args })
        const a = answers[tool]
        if (a === undefined) throw new Error(`no answer for ${tool}`)
        return a as McpResult
      },
    },
  }
  return { h, calls }
}
type McpResult = Awaited<ReturnType<McpHost['mcp']['call']>>

test('db_get reads exists, version and data', async () => {
  const { h, calls } = server({ db_get: F.db_get })
  const got = await dbGet(h, 'SLUG', 'replies/a')
  expect(got).toEqual({ exists: true, version: 1, data: { at: 1, id: 'a', lines: ['One.', 'Two.'] } })
  expect(calls).toEqual([{ server: 'claude-artifacts', tool: 'db_get', args: { slug: 'SLUG', path: 'replies/a' } }])
})

test('a missing document reads as not there', async () => {
  const { h } = server({ db_get: F.db_get_missing })
  expect(await dbGet(h, 'SLUG', 'replies/none')).toEqual({ exists: false })
})

test('db_list gives id, version and data per document', async () => {
  const { h } = server({ db_list: F.db_list })
  expect(await dbList(h, 'SLUG', 'replies')).toEqual([
    { id: 'a', version: 1, data: { at: 1, id: 'a', lines: ['One.', 'Two.'] } },
    { id: 'b', version: 1, data: { at: 2, id: 'b', lines: ['Three.'] } },
  ])
})

test('an empty collection lists as no documents', async () => {
  const { h } = server({ db_list: F.db_list_empty })
  expect(await dbList(h, 'SLUG', 'commands')).toEqual([])
})

test('an error answer throws ArtifactsError', async () => {
  const { h } = server({ db_write: F.db_write_error })
  const err = await dbCreate(h, 'SLUG', 'replies/a', { id: 'a' }).catch((e: unknown) => e)
  expect(err).toBeInstanceOf(ArtifactsError)
  expect((err as ArtifactsError).code).toBe('version_mismatch')
})

test('a server that cannot be reached throws ArtifactsError', async () => {
  const h: McpHost = { mcp: { call: () => Promise.reject(new Error('server not connected')) } }
  expect(await dbGet(h, 'SLUG', 'replies/a').catch((e: unknown) => e)).toBeInstanceOf(ArtifactsError)
})

test('delete sends the version it read', async () => {
  const { h, calls } = server({ db_write: F.db_delete })
  await dbDelete(h, 'SLUG', 'replies/a', 3)
  expect(calls.map(c => c.args)).toEqual([{ slug: 'SLUG', ops: [{ op: 'delete', path: 'replies/a', ifVersion: 3 }] }])
})

test('create sends a set with no ifVersion', async () => {
  const { h, calls } = server({ db_write: F.db_write })
  await dbCreate(h, 'SLUG', 'replies/a', { id: 'a', lines: ['One.'] })
  expect(calls.map(c => c.args)).toEqual([{ slug: 'SLUG', ops: [{ op: 'set', path: 'replies/a', data: { id: 'a', lines: ['One.'] } }] }])
})

test('publish and declare return slug and version', async () => {
  const { h, calls } = server({ publish_version: F.publish, declare_capabilities: F.declare })
  const page = await publishPage(h, { content: '<!DOCTYPE html>', title: 'SpeakIt Panel', icon: 'speaker' })
  expect(page).toEqual({ slug: 'SLUG', version: '1797396947-5a63', url: 'https://claude.ai/artifact/URL' })
  expect(calls[0]?.args).toEqual({ content: '<!DOCTYPE html>', title: 'SpeakIt Panel', icon: 'speaker' })
  expect(await declarePanel(h, 'SLUG', page.version)).toEqual({ version: '1797396949-7644' })
})

test('a republish names the artifact and the version it replaces', async () => {
  const { h, calls } = server({ publish_version: F.republish })
  const page = await publishPage(h, { content: '<!DOCTYPE html>', slug: 'SLUG', baseVersion: '1797396949-7644' })
  expect(page.version).toBe('1797396969-ffd3')
  expect(calls[0]?.args).toEqual({ content: '<!DOCTYPE html>', slug: 'SLUG', base_version: '1797396949-7644' })
})

test('find keeps the user’s own artifacts with their slugs', async () => {
  const { h, calls } = server({ list_artifacts: F.list })
  expect(await findArtifacts(h, 'SpeakIt Panel')).toEqual([
    { slug: 'SLUG', title: 'SpeakIt Panel probe', mine: true, version: '1797396949-7644', updatedAt: '2026-12-16T04:55:49Z', url: 'https://claude.ai/artifact/URL' },
  ])
  expect(calls[0]?.args).toEqual({ query: 'SpeakIt Panel' })
})

test('get gives version, title and url, and nothing for one that is gone', async () => {
  const live = server({ get_artifact: F.get }).h
  expect(await getArtifact(live, 'SLUG')).toEqual({ version: '1797396949-7644', title: 'SpeakIt Panel probe', url: 'https://claude.ai/artifact/URL' })
  const gone = server({ get_artifact: F.get_missing }).h
  expect(await getArtifact(gone, 'SLUG')).toBeUndefined()
})

test('the panel declaration is owner-only on all three paths', async () => {
  const { h, calls } = server({ declare_capabilities: F.declare })
  await declarePanel(h, 'SLUG', 'v1')
  expect(calls[0]?.args).toEqual({
    slug: 'SLUG',
    base_version: 'v1',
    capabilities: {
      tts: {},
      db: {
        rules: [
          { path: 'replies', read: 'owner', write: 'owner' },
          { path: 'commands', read: 'owner', write: 'owner' },
          { path: 'panel', read: 'owner', write: 'owner' },
      { path: 'reading', read: 'owner', write: 'owner' },
        ],
      },
    },
  })
})
