import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
import { profileSchema, projectSchema, utcInstantSchema } from '../../packages/personal-agent/src/domain/model.js'
import type { InboxResponse } from '../../packages/personal-agent/src/inbox/protocol.js'
import { createInboxService } from '../../packages/personal-agent/src/inbox/service.js'
import { createIdentityBoundary } from '../../packages/personal-agent/src/policy/identity.js'
import { openWorkStore, type InboxWorkCursor } from '../../packages/personal-agent/src/storage/store.js'

const at = utcInstantSchema.parse('2026-11-07T08:00:00.000Z')
const device = { deviceId: 'pagination-device', verifiedAt: at }
const profile = profileSchema.parse({ id: 'pagination-profile', ownerId: 'pagination-owner', policyVersion: 'pagination-policy',
  verifiedAccounts: [], verifiedDevices: [device] })
const scope = { ownerId: profile.ownerId, profileId: profile.id }
const project = projectSchema.parse({ ...scope, id: 'pagination-project', kind: 'project', title: 'Inbox paging',
  purpose: 'List earlier tasks.', resourceRefs: [], status: 'active', successCriteria: ['Page the inbox.'], planRevision: 1, milestones: [] })
const owner = { ...scope, deviceId: device.deviceId, clientId: 'pagination-client', sessionId: 'pagination-session' }

function encode(cursor: InboxWorkCursor): string {
  return Buffer.from(JSON.stringify([cursor.bucket, cursor.updatedAt, cursor.rowid]), 'utf8').toString('base64url')
}

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'dshpa-pagination-'))
  const identity = createIdentityBoundary(id => id === profile.id ? profile : undefined)
  const token = identity.bindOwner(owner)!
  const store = openWorkStore(dir)
  store.insertProject(project)
  const inbox = createInboxService({ store, identity, resolveSession: () => true, now: () => at })
  onTestFinished(() => { try { store.close() } finally { rmSync(dir, { recursive: true, force: true }) } })
  return { store, token, call: (input: unknown, authority: unknown = token): Promise<InboxResponse> => inbox.handle(authority, input) }
}

async function createTasks(call: (input: unknown) => Promise<InboxResponse>, count: number): Promise<string[]> {
  const ids: string[] = []
  for (let index = 0; index < count; index += 1) {
    const created = await call({ type: 'create_task', projectId: project.id, sessionId: owner.sessionId,
      commandId: `pagination-${index}`, outcome: `Task number ${index}` })
    if (!created.ok || created.kind !== 'updated' || !created.taskId) throw new Error(JSON.stringify(created))
    ids.push(created.taskId)
  }
  return ids
}

describe('inbox task pagination', () => {
  it('pages later tasks by an exclusive cursor and projects them like the snapshot', async () => {
    const { store, call } = fixture()
    const ids = await createTasks(input => call(input), 3)

    const first = store.listInboxWorkPage(scope, undefined, 2)
    expect(first.states).toHaveLength(2)
    expect(first.next).toBeDefined()
    expect(await call({ type: 'snapshot' })).toMatchObject({ ok: true, kind: 'snapshot' })

    const page = await call({ type: 'tasks_page', cursor: encode(first.next!) })
    expect(page.ok, JSON.stringify(page)).toBe(true)
    if (!page.ok || page.kind !== 'tasks_page') throw new Error(JSON.stringify(page))
    const remaining = ids.filter(id => !first.states.some(state => state.task.id === id))
    expect(page.tasks.map(task => task.id)).toEqual(remaining)
    expect(page.nextCursor).toBeUndefined()
    expect(page.tasks[0]).toMatchObject({ projectId: project.id, sessionId: owner.sessionId })

    const exhausted = store.listInboxWorkPage(scope, first.next, 2)
    expect(exhausted.states.map(state => state.task.id)).toEqual(remaining)
    expect(exhausted.next).toBeUndefined()
  })

  it('rejects malformed cursors and other owners', async () => {
    const { call } = fixture()
    await createTasks(input => call(input), 1)
    expect(await call({ type: 'tasks_page', cursor: 'not-a-cursor!' })).toEqual({ ok: false, code: 'invalid_input' })
    expect(await call({ type: 'tasks_page', cursor: 'AAAA' })).toEqual({ ok: false, code: 'invalid_input' })
    expect(await call({ type: 'tasks_page', cursor: 'e30' })).toEqual({ ok: false, code: 'invalid_input' })
    expect(await call({ type: 'tasks_page', cursor: 'AAAA' }, 'not-a-token')).toEqual({ ok: false, code: 'permission_denied' })
  })
})
