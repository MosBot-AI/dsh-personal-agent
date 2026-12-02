import { randomUUID } from 'node:crypto'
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
  let clock = Date.parse(at)
  const now = () => utcInstantSchema.parse(new Date(clock += 1_000).toISOString())
  const inbox = createInboxService({ store, identity, resolveSession: () => true, now })
  onTestFinished(() => { try { store.close() } finally { rmSync(dir, { recursive: true, force: true }) } })
  return { store, identity, token, now, call: (input: unknown, authority: unknown = token): Promise<InboxResponse> => inbox.handle(authority, input) }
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
  it('pages across status buckets with chained cursors and projects like the snapshot', async () => {
    const { store, now, call } = fixture()
    const ids = await createTasks(input => call(input), 3)
    const [oldest, middle, newest] = ids as [string, string, string]

    // The oldest task waits for input, so it sorts into the first bucket regardless of its instant.
    const ref = { ...scope, taskId: oldest as never }
    const queued = store.getWork(ref)!
    const started = store.applyEvent(ref, { type: 'start', at: now(), expectedVersion: queued.task.version,
      attemptId: queued.attempt.id, generation: queued.attempt.generation, executor: 'pagination-fixture' })
    if (!started.ok) throw new Error(started.code)
    const waiting = store.applyEvent(ref, { type: 'wait', at: now(), expectedVersion: started.state.task.version,
      attemptId: started.state.attempt.id, generation: started.state.attempt.generation,
      wait: { reason: 'input', referenceId: 'pagination-question', resumeCondition: 'Wait for the owner.' } })
    if (!waiting.ok) throw new Error(waiting.code)

    const first = store.listInboxWorkPage(scope, undefined, 2)
    expect(first.states.map(state => state.task.id)).toEqual([oldest, newest])
    expect(first.next).toBeDefined()

    const page = await call({ type: 'tasks_page', cursor: encode(first.next!) })
    expect(page.ok, JSON.stringify(page)).toBe(true)
    if (!page.ok || page.kind !== 'tasks_page') throw new Error(JSON.stringify(page))
    expect(page.tasks.map(task => task.id)).toEqual([middle])
    expect(page.nextCursor).toBeUndefined()
    expect(page.tasks[0]).toMatchObject({ projectId: project.id, sessionId: owner.sessionId })

    const snapshotResult = await call({ type: 'snapshot' })
    expect(snapshotResult).toMatchObject({ ok: true, kind: 'snapshot' })
    if (!snapshotResult.ok || snapshotResult.kind !== 'snapshot') throw new Error(JSON.stringify(snapshotResult))
    expect(snapshotResult.snapshot.tasksCursor).toBeUndefined()
    expect(snapshotResult.snapshot.tasks.map(task => task.id)).toEqual([oldest, newest, middle])
  })

  it('exposes a snapshot cursor once the first page fills and follows it to the end', async () => {
    const { call } = fixture()
    const ids = await createTasks(input => call(input), 65)
    const snapshotResult = await call({ type: 'snapshot' })
    if (!snapshotResult.ok || snapshotResult.kind !== 'snapshot') throw new Error(JSON.stringify(snapshotResult))
    expect(snapshotResult.snapshot.tasks).toHaveLength(64)
    expect(snapshotResult.snapshot.tasksCursor).toBeTypeOf('string')

    const remaining = new Set(ids)
    for (const task of snapshotResult.snapshot.tasks) remaining.delete(task.id)
    const page = await call({ type: 'tasks_page', cursor: snapshotResult.snapshot.tasksCursor! })
    if (!page.ok || page.kind !== 'tasks_page') throw new Error(JSON.stringify(page))
    expect(page.tasks.map(task => task.id).sort()).toEqual([...remaining].sort())
    expect(page.nextCursor).toBeUndefined()
  })

  it('reads one task by id with the owner scope', async () => {
    const { call } = fixture()
    const [id] = await createTasks(input => call(input), 1)
    const inspected = await call({ type: 'task_inspect', taskId: id })
    expect(inspected.ok, JSON.stringify(inspected)).toBe(true)
    if (!inspected.ok || inspected.kind !== 'task') throw new Error(JSON.stringify(inspected))
    expect(inspected.task).toMatchObject({ id, projectId: project.id, sessionId: owner.sessionId })
    expect(await call({ type: 'task_inspect', taskId: randomUUID() })).toEqual({ ok: false, code: 'not_found' })
    expect(await call({ type: 'task_inspect', taskId: id }, 'not-a-token')).toEqual({ ok: false, code: 'permission_denied' })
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
