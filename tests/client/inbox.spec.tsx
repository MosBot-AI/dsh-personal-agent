// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { MemoryActiveRecord, MemoryScope } from '@mosbot-ai/dshpa-plugin-api'
import { beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest'
import { dictionaries, type Translate } from '../../packages/personal-agent/src/client/copy.js'
import { createInboxMemory, Inbox, type ConnectionSnapshot, type InboxConnection } from '../../packages/personal-agent/src/client/inbox.js'
import { apply, createInboxPort } from '../../packages/personal-agent/src/client/index.js'
import { skillResponseSchema } from '../../packages/personal-agent/src/context/skill-contract.js'
import type { InboxPort, InboxRequest, InboxResponse, InboxSnapshot, InboxTask } from '../../packages/personal-agent/src/inbox/protocol.js'

beforeAll(() => Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }))

const t: Translate = key => dictionaries.en[key]
const project = { id: 'project', title: 'Workbench', purpose: 'Inspect requested outcomes.' }
const session = { id: 'primary-session', label: 'Primary conversation' }
const verifiedAt = '2026-11-07T08:00:00.000Z'

function memoryRecord(scope: MemoryScope, id: string, text: string, overrides: Partial<MemoryActiveRecord> = {}): MemoryActiveRecord {
  return { id, ownerId: 'owner', profileId: 'profile', scope, value: { kind: 'fact', text }, state: 'active',
    revision: 1, validFrom: verifiedAt, sourceEventIds: [`source-${id}`], origin: 'explicit', confidence: 1, ...overrides }
}

function task(id: string, overrides: Partial<InboxTask> = {}): InboxTask {
  return {
    id,
    projectId: project.id,
    sessionId: session.id,
    outcome: `Task ${id}`,
    status: 'queued',
    runtime: 'inactive',
    version: 1,
    artifacts: [],
    deliveries: [],
    ...overrides,
  }
}

function snapshot(overrides: Partial<InboxSnapshot> = {}): InboxSnapshot {
  return { workerConfigured: true, sessions: [session], projects: [project], tasks: [], approvals: [], ...overrides }
}

function connection() {
  let current: ConnectionSnapshot = 'connected:1'
  const listeners = new Set<() => void>()
  const source: InboxConnection = {
    getSnapshot: () => current,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
  return {
    source,
    change(next: ConnectionSnapshot) {
      current = next
      for (const listener of listeners) listener()
    },
  }
}

async function mount(port: InboxPort, language: Translate = t) {
  const node = document.createElement('div')
  document.body.append(node)
  const root = createRoot(node)
  const carrier = connection()
  const open = vi.fn(async () => true)
  const save = vi.fn()
  onTestFinished(async () => {
    await act(async () => root.unmount())
    node.remove()
  })
  await act(async () => root.render(<Inbox t={language} port={port} connection={carrier.source} openSession={open} saveArtifact={save} />))
  return { node, carrier, open, save }
}

function button(node: ParentNode, name: string): HTMLButtonElement {
  const result = [...node.querySelectorAll('button')].find(button =>
    button.getAttribute('aria-label') === name || button.textContent?.trim() === name)
  if (!result) throw new Error(`Missing button ${name}`)
  return result
}

function taskButton(node: ParentNode, outcome: string): HTMLButtonElement {
  const result = [...node.querySelectorAll<HTMLButtonElement>('.dshpa-task-row')].find(button =>
    button.firstElementChild?.textContent === outcome)
  if (!result) throw new Error(`Missing task ${outcome}`)
  return result
}

function field(node: ParentNode, name: string): HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement {
  const label = [...node.querySelectorAll('label')].find(label => label.firstChild?.textContent === name)
  const result = label?.querySelector('input,textarea,select')
  if (!result) throw new Error(`Missing field ${name}`)
  return result as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
}

async function click(element: HTMLButtonElement) {
  await act(async () => { element.click() })
}

async function fill(element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  await act(async () => {
    const prototype = Object.getPrototypeOf(element)
    Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(element, value)
    element.dispatchEvent(new Event(element.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  })
}

describe('native Inbox client', () => {
  it('retires unavailable panels on refresh and remounts them on reconnect', async () => {
    const enabled = snapshot({ knowledgeConfigured: true, mobileConfigured: true })
    let current = enabled
    const port = vi.fn<InboxPort>(async request => {
      if (request.type === 'snapshot') return { ok: true, kind: 'snapshot', snapshot: current }
      if (request.type === 'mobile_devices') return { ok: true, kind: 'mobile_devices', available: true, devices: [] }
      throw new Error('Unexpected request')
    })
    const { node, carrier } = await mount(port)
    const work = node.querySelector('.dshpa-work')!
    const panels = (label: Parameters<Translate>[0]) => [...work.querySelectorAll('h2,summary')]
      .filter(element => element.textContent === t(label))
    const refresh = () => click(node.querySelector<HTMLButtonElement>('.dshpa-header-actions button')!)
    const goals = panels('plan.heading')[0]
    expect(goals).toBeDefined()
    expect(panels('mobile.title')).toHaveLength(1)
    expect(panels('knowledge.heading')).toHaveLength(1)
    expect(panels('skills.title')).toHaveLength(1)

    current = snapshot({ recoveryMode: 'restore' })
    await refresh()
    expect(panels('plan.heading')).toHaveLength(1)
    expect(panels('plan.heading')[0]).toBe(goals)
    expect(panels('mobile.title')).toHaveLength(0)
    expect(panels('knowledge.heading')).toHaveLength(0)
    expect(panels('skills.title')).toHaveLength(0)

    current = enabled
    await refresh()
    expect(panels('plan.heading')).toHaveLength(1)
    expect(panels('plan.heading')[0]).toBe(goals)
    expect(panels('mobile.title')).toHaveLength(1)
    expect(panels('knowledge.heading')).toHaveLength(1)
    expect(panels('skills.title')).toHaveLength(1)
    await fill(field(node, t('knowledge.query')), 'Prior generation')
    expect(field(node, t('knowledge.query')).value).toBe('Prior generation')

    await act(async () => carrier.change('disconnected:1'))
    expect(panels('knowledge.heading')).toHaveLength(0)
    await act(async () => carrier.change('connected:2'))
    expect(panels('plan.heading')).toHaveLength(1)
    expect(panels('plan.heading')[0]).not.toBe(goals)
    expect(panels('mobile.title')).toHaveLength(1)
    expect(panels('knowledge.heading')).toHaveLength(1)
    expect(panels('skills.title')).toHaveLength(1)
    expect(field(node, t('knowledge.query')).value).toBe('')
  })

  it('requires the exact approved draft before offering publication', async () => {
    const work = task('draft-task')
    const digest = 'd'.repeat(64)
    const operationId = `github-draft-${'a'.repeat(64)}`
    const payload = { operationId, repository: { id: 42, owner: 'TestOrg', name: 'DedicatedTest' }, base: 'main', baseSha: 'a'.repeat(40),
      head: `dshpa-draft/${'a'.repeat(64)}`, headSha: 'b'.repeat(40), path: 'draft.md', title: 'Test draft',
      body: '<img src=x onerror=alert(1)>', content: '# New file', contentDigest: 'e'.repeat(64), preparedAt: verifiedAt, draft: true as const }
    let prepared = false
    let approved = false
    const port = vi.fn<InboxPort>(async request => {
      if (request.type === 'snapshot') return { ok: true, kind: 'snapshot', snapshot: snapshot({ githubDraft: { projectId: project.id },
        tasks: [prepared ? { ...work, status: 'running', version: 2 } : work], approvals: prepared && !approved ? [{
          id: operationId, taskId: work.id, version: 0, digest, expiresAt: '2099-01-01T00:00:00.000Z', kind: 'github.draft_pull_request',
          accountId: 'github:17', resourceRef: 'github:42:TestOrg/DedicatedTest', dataScope: ['github-test-draft'], preview: JSON.stringify(payload),
        }] : [],
      }) }
      if (request.type === 'github_draft_prepare') prepared = true
      if (request.type === 'approval') { approved = request.digest === digest; return { ok: true, kind: 'updated' } }
      return { ok: true, kind: 'github_draft', draft: { payload, digest, approval: approved ? 'approved' : 'pending',
        effect: request.type === 'github_draft_dispatch' ? 'dispatching' : approved ? 'authorized' : 'prepared', revoked: false } }
    })
    const { node } = await mount(port)
    await click(taskButton(node, work.outcome))
    await fill(field(node, 'Draft pull request title'), payload.title)
    await fill(field(node, 'Draft pull request body'), payload.body)
    await fill(field(node, 'New Markdown file content'), payload.content)
    await click(button(node, 'Prepare exact draft'))
    expect(node.querySelector('img')).toBeNull()
    expect([...node.querySelectorAll('button')].some(item => item.textContent === 'Publish approved test draft')).toBe(false)
    await click(button(node, 'Approve exact action'))
    await click(button(node, 'Refresh draft status'))
    await click(button(node, 'Publish approved test draft'))
    expect(port.mock.calls.map(([request]) => request)).toContainEqual({ type: 'github_draft_dispatch', taskId: work.id,
      operationId, expectedVersion: 2 })
    })

  it('starts desktop work from an explicit app selection and exposes takeover outside the selected task', async () => {
    const application = 'com.apple.TextEdit'
    const leaseId = '67f19c5a-b331-47a9-aad0-f8fdb871cb01'
    let work = task('desktop', { canStartDesktop: true })
    let activity: NonNullable<InboxSnapshot['desktopActivities']>[number] | undefined
    const other = task('background')
    const port = vi.fn<InboxPort>(async request => {
      if (request.type === 'snapshot') return { ok: true, kind: 'snapshot', snapshot: snapshot({
        desktopTargets: [{ application }], desktopActivities: activity ? [activity] : [], tasks: [work, other],
      }) }
      if (request.type === 'desktop_start') {
        work = { ...work, status: 'running', runtime: 'active', canStartDesktop: false, desktopApplication: application }
        activity = { taskId: work.id, application, leaseId, phase: 'automation', inFlight: true }
      } else if (request.type === 'desktop_takeover' && activity) {
        activity = { ...activity, phase: 'human', inFlight: false }
        work = { ...work, version: 4, status: 'waiting_environment', runtime: 'inactive', canStartDesktop: true }
      } else throw new Error(`Unexpected ${request.type}`)
      return { ok: true, kind: 'updated', taskId: work.id }
    })
    const { node } = await mount(port)
    await click(taskButton(node, work.outcome))
    expect(button(node, 'Authorize and start desktop work').disabled).toBe(true)
    await fill(field(node, 'Approved application'), application)
    await click(button(node, 'Authorize and start desktop work'))
    expect(port.mock.calls.map(([request]) => request)).toContainEqual({
      type: 'desktop_start', taskId: work.id, expectedVersion: 1, cursor: expect.any(String), application,
    })
    await click(taskButton(node, other.outcome))
    await click(button(node, 'Take over desktop'))
    expect(port.mock.calls.map(([request]) => request)).toContainEqual({ type: 'desktop_takeover', taskId: work.id, leaseId })
    expect(node.textContent).toContain('You have desktop control')
    await click(taskButton(node, work.outcome))
    await click(button(node, 'Continue with a new desktop lease'))
    expect(port.mock.calls.map(([request]) => request)).toContainEqual({
      type: 'desktop_start', taskId: work.id, expectedVersion: 4, cursor: expect.any(String), application,
    })
  })

  it('keeps GitHub pages on their exact read scope and renders issue text literally', async () => {
    const binding = { account: { id: 7, login: 'Owner' }, repository: { id: 42, owner: 'Org', name: 'Repo' } }
    const cursor = 'c2bcbb6d-3db1-45e1-b79a-7fc9c2e0db16'
    const payload = '<img src=x onerror=alert(1)>'
    const port = vi.fn<InboxPort>(async request => {
      if (request.type === 'snapshot') return { ok: true, kind: 'snapshot', snapshot: snapshot({ githubRead: { projectId: project.id } }) }
      if (request.type === 'connector_status') return { ok: true, kind: 'connector_status', binding, fingerprint: 'a'.repeat(64) }
      if (request.type === 'connector_read' && !request.read.cursor) return { ok: true, kind: 'connector_page', binding,
        fingerprint: 'a'.repeat(64), nextCursor: cursor, items: [{ id: 7, number: 12, kind: 'issue', author: 'reviewer',
          title: 'Owner evidence', createdAt: verifiedAt, updatedAt: verifiedAt, text: payload, url: 'https://github.com/Org/Repo/issues/12' }] }
      if (request.type === 'connector_read') return { ok: false, code: 'rate_limited', retryAt: verifiedAt }
      throw new Error(`Unexpected ${request.type}`)
    })
    const { node } = await mount(port)
    await click(button(node, 'Verify GitHub connection'))
    expect(node.textContent).toContain('Org/Repo · Owner')
    await click(button(node, 'Read repository issues'))
    expect(node.querySelector('pre')?.textContent).toBe(payload)
    expect(node.querySelector('img')).toBeNull()
    await click(button(node, 'Next GitHub page'))
    expect(port.mock.calls.map(([request]) => request)).toContainEqual({ type: 'connector_read', projectId: project.id,
      read: { operation: 'issues', cursor } })
    expect(node.textContent).toContain('The connector is rate limited until')
  })

  it('shows missing roots and opens exact knowledge pages as plain text', async () => {
    const roots = [{ id: 'llmwiki', status: 'unavailable' as const, files: 0 }, { id: 'local', status: 'available' as const, files: 1 }]
    const source = { ref: { rootId: 'local', id: 'a'.repeat(64) }, path: '资料.md', revision: 'b'.repeat(64) }
    const payload = '<img src=x onerror=alert(1)>'
    const port = vi.fn<InboxPort>(async request => {
      if (request.type === 'snapshot') return { ok: true, kind: 'snapshot', snapshot: snapshot({ knowledgeConfigured: true }) }
      if (request.type === 'knowledge_status') return { ok: true, kind: 'knowledge_status', roots }
      if (request.type === 'knowledge_search') return { ok: true, kind: 'knowledge_search', roots, hits: [{ ...source, snippet: payload }] }
      if (request.type === 'knowledge_read' && request.offset === 0) {
        return { ok: true, kind: 'knowledge_page', source, text: payload, totalBytes: 50, nextOffset: payload.length }
      }
      if (request.type === 'knowledge_read') return { ok: false, code: 'stale_source' }
      throw new Error(`Unexpected ${request.type}`)
    })
    const { node } = await mount(port)
    await click(button(node, 'Check sources'))
    expect(node.textContent).toContain('llmwiki · Unavailable')
    await fill(field(node, 'Knowledge keywords'), '资料 Review')
    await click(button(node, 'Search documents'))
    await click(button(node, 'local / 资料.md'))
    expect(node.querySelector('pre')?.textContent).toBe(payload)
    expect(node.querySelector('img')).toBeNull()
    await click(button(node, 'Next page'))
    expect(port.mock.calls.map(([request]) => request)).toContainEqual({ type: 'knowledge_read', ref: source.ref,
      revision: source.revision, offset: payload.length })
    expect(node.textContent).toContain('This source changed or is unavailable.')
    expect(node.textContent).not.toContain(payload)
  })

  it('reuses a previous plan as a draft and opens weekly review through the read-only request', async () => {
    const saved = { title: 'Current goal', purpose: 'Current outcome.', successCriteria: ['Check the latest result.'],
      priority: 'normal' as const, milestones: [] }
    const previous = { ...saved, title: 'Earlier goal' }
    const requests: InboxRequest[] = []
    const { node } = await mount(async request => {
      if (request.type === 'snapshot') return { ok: true, kind: 'snapshot', snapshot: snapshot() }
      requests.push(request)
      if (request.type === 'project_plan') return { ok: true, kind: 'project_plan', plan: { projectId: project.id,
        kind: 'goal', revision: 2, draft: saved, history: [
          { revision: 2, draft: saved, rationale: 'Prioritize the exact outcome.' }, { revision: 1, draft: previous },
        ] } }
      if (request.type === 'save_plan') return { ok: true, kind: 'updated', projectId: project.id }
      if (request.type === 'project_review') return { ok: true, kind: 'project_review', at: verifiedAt, needsPriority: false, projects: [] }
      throw new Error(`Unexpected ${request.type}`)
    })
    await click(button(node, project.title))
    expect(field(node, 'Plan title').value).toBe(saved.title)
    expect(node.textContent).toContain('Prioritize the exact outcome.')
    await click(button(node, 'Use as a new draft'))
    expect(field(node, 'Plan title').value).toBe(previous.title)
    await fill(field(node, 'Reason for this plan revision'), 'Reuse after checking the new scope.')
    await click(button(node, 'Save plan'))
    expect(requests).toContainEqual(expect.objectContaining({ type: 'save_plan', projectId: project.id,
      expectedRevision: 2, draft: previous, rationale: 'Reuse after checking the new scope.' }))
    await click(button(node, 'Weekly review'))
    expect(requests.at(-1)).toEqual({ type: 'project_review' })
  })

  it('reviews scoped memory and retries a pending forget with its exact command', async () => {
    const scope = { kind: 'project', projectId: project.id } as const
    const confirmed = memoryRecord(scope, 'memory-one', '<img src=x onerror=alert(1)>', { revision: 2 })
    const inferred = memoryRecord(scope, 'memory-two', 'Unconfirmed suggestion', { origin: 'inferred', confidence: 0.4 })
    const replacement = memoryRecord(scope, 'memory-new', 'Owner-corrected preference')
    let records = [confirmed]
    let pendingForget: Extract<InboxRequest, { type: 'memory_forget' }> | undefined
    const requests: InboxRequest[] = []
    const { node } = await mount(async request => {
      if (request.type === 'snapshot') return { ok: true, kind: 'snapshot', snapshot: snapshot({ memoryConfigured: true }) }
      requests.push(request)
      if (request.type === 'memory_search') return { ok: true, kind: 'memory_records', confirmed: records, inferred: [inferred] }
      if (request.type === 'memory_inspect') return { ok: true, kind: 'memory_records', confirmed: [confirmed], inferred: [] }
      if (request.type === 'memory_remember') return { ok: true, kind: 'memory_change', state: 'completed', recordId: 'created', revision: 1 }
      if (request.type === 'memory_correct') {
        records = [replacement]
        return { ok: true, kind: 'memory_change', state: 'completed', recordId: replacement.id, revision: 1 }
      }
      if (request.type === 'memory_forget') {
        if (pendingForget) {
          expect(request).toEqual(pendingForget)
          return { ok: true, kind: 'memory_change', state: 'completed', recordId: replacement.id, revision: 2 }
        }
        pendingForget = request
        records = []
        return { ok: true, kind: 'memory_change', state: 'pending', recordId: replacement.id, revision: 2 }
      }
      throw new Error(`Unexpected memory operation ${request.type}`)
    })
    const panel = node.querySelector<HTMLDetailsElement>('.dshpa-memory')!
    panel.open = true
    await fill(field(panel, 'Memory scope'), 'project')
    await fill(field(panel, 'Project'), project.id)
    await click(button(panel, 'List recent memories'))
    expect(requests[0]).toEqual({ type: 'memory_search', scope, query: '' })
    expect(panel.textContent).toContain('Confirmed memories')
    expect(panel.textContent).toContain('Inferred candidates')
    expect(panel.textContent).toContain('40%')
    expect(panel.textContent).toContain('source-memory-one')
    expect(panel.textContent).toContain('<img src=x onerror=alert(1)>')
    expect(panel.querySelector('img')).toBeNull()
    expect(panel.textContent).toContain('Older backups can retain it')
    await fill(field(panel, 'Search text'), 'scope keyword')
    await click(button(panel, 'Search memory'))
    expect(requests.at(-1)).toEqual({ type: 'memory_search', scope, query: 'scope keyword' })
    await fill(field(panel, 'Search text'), '')

    await click(button(panel, 'Remember a fact'))
    await fill(field(panel, 'Memory text'), 'Keep a user-entered fact')
    await fill(field(panel, 'Expires at (UTC, optional)'), '2031-01-02T13:05')
    await click(button(panel, 'Save memory'))
    expect(requests.at(-1)).toEqual({ type: 'memory_remember', scope, commandId: expect.any(String),
      text: 'Keep a user-entered fact', validUntil: '2031-01-02T13:05:00.000Z' })
    expect(panel.textContent).toContain('Memory change saved.')
    expect(panel.textContent).not.toContain('source-memory-one')

    await click(button(panel, 'List recent memories'))
    await click(button(panel, 'Inspect memory'))
    expect(requests.at(-1)).toEqual({ type: 'memory_inspect', scope, recordId: confirmed.id })
    expect(panel.textContent).not.toContain('Unconfirmed suggestion')
    await click(button(panel, 'Correct memory'))
    await fill(field(panel, 'Memory text'), 'Owner-corrected preference')
    await click(button(panel, 'Save memory'))
    expect(requests.at(-1)).toEqual({ type: 'memory_correct', scope, commandId: expect.any(String),
      text: 'Owner-corrected preference', recordId: confirmed.id, expectedRevision: 2 })

    await click(button(panel, 'List recent memories'))
    await click(button(panel, 'Forget memory'))
    expect(requests.at(-1)?.type).toBe('memory_search')
    await click(button(panel, 'Confirm forget'))
    expect(pendingForget).toEqual({ type: 'memory_forget', scope, commandId: expect.any(String),
      recordId: replacement.id, expectedRevision: replacement.revision })
    expect(panel.textContent).toContain('Provider sync is pending.')
    expect(panel.textContent).not.toContain(replacement.value.kind === 'fact' ? replacement.value.text : '')
    await fill(field(panel, 'Memory scope'), 'profile')
    expect(panel.textContent).not.toContain('Provider sync is pending.')
    await fill(field(panel, 'Memory scope'), 'project')
    await fill(field(panel, 'Project'), project.id)
    expect(panel.textContent).toContain('Provider sync is pending.')
    await click(button(panel, 'Retry provider sync'))
    expect(panel.textContent).toContain('Memory change saved.')
    expect(panel.textContent).not.toContain('Provider sync is pending.')
  })

  it('discards delayed memory replies on scope changes and disconnect', async () => {
    const work = task('memory-task')
    const held = Promise.withResolvers<InboxResponse>()
    let heldSignal: AbortSignal | undefined
    let forged = true
    const old = memoryRecord({ kind: 'profile' }, 'stale-profile-memory', 'Profile memory from an earlier request')
    const current = memoryRecord({ kind: 'task', taskId: work.id }, 'current-task-memory', 'Task-scoped fact')
    const { node, carrier } = await mount(async (request, signal) => {
      if (request.type === 'snapshot') return { ok: true, kind: 'snapshot', snapshot: snapshot({ memoryConfigured: true, tasks: [work] }) }
      if (request.type !== 'memory_search') throw new Error('Unexpected memory operation')
      if (request.scope.kind === 'profile') {
        heldSignal = signal
        return held.promise
      }
      return { ok: true, kind: 'memory_records', confirmed: [forged ? old : current], inferred: [] }
    })
    const panel = node.querySelector<HTMLDetailsElement>('.dshpa-memory')!
    panel.open = true
    await click(button(panel, 'List recent memories'))
    expect(heldSignal?.aborted).toBe(false)
    await fill(field(panel, 'Memory scope'), 'task')
    await fill(field(panel, 'Task'), work.id)
    expect(heldSignal?.aborted).toBe(true)
    await act(async () => held.resolve({ ok: true, kind: 'memory_records', confirmed: [old], inferred: [] }))
    expect(panel.textContent).not.toContain('Profile memory from an earlier request')
    await click(button(panel, 'List recent memories'))
    expect(panel.textContent).not.toContain('Profile memory from an earlier request')
    forged = false
    await click(button(panel, 'List recent memories'))
    expect(panel.textContent).toContain('Task-scoped fact')
    await act(async () => carrier.change('disconnected:1'))
    expect(panel.textContent).not.toContain('Task-scoped fact')
    await act(async () => carrier.change('connected:2'))
    expect(panel.textContent).not.toContain('Task-scoped fact')
  })

  it('saves a routine draft separately from arming and displays a committed reminder', async () => {
    const requests: InboxRequest[] = []
    let routines: NonNullable<InboxSnapshot['schedules']>['routines'] = []
    const { node } = await mount(async request => {
      if (request.type === 'snapshot') return { ok: true, kind: 'snapshot', snapshot: snapshot({
        schedules: { routines, reminders: [{ id: 'reminder', title: 'Check the build', text: 'Read the results.',
          intendedAt: verifiedAt, deliveredAt: verifiedAt }] },
      }) }
      requests.push(request)
      if (request.type === 'save_routine' && request.draft.target.kind === 'reminder') {
        const { title, target, timing, misfire } = request.draft
        routines = [{ id: 'routine-id', revision: 1, state: 'draft', title, target, timing, misfire }]
      }
      return { ok: true, kind: 'updated' }
    })
    expect(node.querySelector('#dshpa-reminders')?.textContent).toBe('Reminders')
    expect(node.textContent).toContain('Read the results.')
    await click(button(node, 'New routine'))
    await fill(field(node, 'Routine title'), 'Review after lunch')
    await fill(field(node, 'Scheduled time (UTC)'), '2026-11-07T13:00')
    await fill(field(node, 'Reminder message'), 'Inspect the exact build.')
    await click(button(node, 'Save draft'))
    expect(requests).toEqual([expect.objectContaining({ type: 'save_routine', draft: {
      title: 'Review after lunch', timing: { kind: 'at', at: '2026-11-07T13:00:00.000Z' },
      misfire: 'skip', target: { kind: 'reminder', text: 'Inspect the exact build.' },
    } })])
    await click(button(node, 'Arm schedule'))
    expect(requests.at(-1)).toMatchObject({ type: 'arm_routine', routineId: 'routine-id', expectedRevision: 1 })
  })

  it('shows metered, uncertain, and unpriced usage separately alongside routine progress', async () => {
    const work = task('progress', { progress: { summary: 'Latest scoped update.', at: verifiedAt } })
    const { node } = await mount(async () => ({ ok: true, kind: 'snapshot', snapshot: snapshot({
      tasks: [work], usage: {
        day: '2026-11-07', currencies: [{ currency: 'USD', spentMicros: 50_000, reservedMicros: 100_000,
          uncertainMicros: 200_000, olderHeldMicros: 25_000, dailyLimitMicros: 1_000_000, overflow: false }],
        calls: 7, unknownCalls: 2, uncertainCalls: 1, routing: 'pricing_unavailable',
        tokens: { input: 70, output: 20, cacheRead: 40, cacheWrite: 6 },
        workerSlots: { active: 4, limit: 4 }, gpu: { active: 1, queued: 2, limit: 1 },
        attention: { mode: 'observe', version: 1, day: '2026-11-07', timeZone: 'Asia/Shanghai', unsolicited: 0, limit: 3,
          suppressed: 8, recent: [{ id: 'one', reason: 'quiet_hours', at: verifiedAt }] },
      },
    }) }))
    const usage = node.querySelector('.dshpa-usage')
    expect(usage?.querySelector('summary')?.textContent).toBe('Compute and attention usage')
    const fields = Object.fromEntries([...usage!.querySelectorAll('dt')].map(label =>
      [label.textContent, label.nextElementSibling?.textContent]))
    expect(fields).toMatchObject({ 'Calls with unknown price': '2', 'Calls awaiting reconciliation': '1',
      'Worker slots': '4 / 4', 'Heavy GPU jobs queued': '2', 'Cache read tokens': '40', 'Proactive mode': 'Observe',
      'Background assessment': 'Pricing required' })
    expect(fields['Uncertain ceiling']).toMatch(/USD\s+0\.20/u)
    expect(usage?.textContent).toContain('quiet_hours')
    await click(taskButton(node, work.outcome))
    expect(node.querySelector('[aria-label="Latest progress"]')?.textContent).toContain('Latest scoped update.')
  })

  it('presents exact approvals and blocking questions before results and other work', async () => {
    const waiting = task('question', {
      status: 'waiting_input',
      wait: { reason: 'input', referenceId: 'question-ref', prompt: 'Which source should be used?' },
    })
    const result = task('result', { status: 'completed', verifiedAt })
    const routine = task('routine')
    const approval = {
      id: 'approval-1', taskId: waiting.id, version: 4, digest: 'f'.repeat(64), expiresAt: '2099-11-07T08:00:00.000Z',
      kind: 'publish', accountId: 'scoped-account', resourceRef: 'resource-1', recipient: 'exact-recipient',
      dataScope: ['approved-summary'], preview: 'Publish the verified summary.',
    }
    let current = snapshot({ tasks: [routine, result, waiting], approvals: [approval] })
    const port = vi.fn<InboxPort>(async request => {
      switch (request.type) {
        case 'snapshot': return { ok: true, kind: 'snapshot', snapshot: current }
        case 'approval':
          current = { ...current, approvals: [] }
          return { ok: true, kind: 'updated', taskId: waiting.id }
        case 'answer':
          current = { ...current, tasks: [routine, result, task(waiting.id, { version: 2 })] }
          return { ok: true, kind: 'updated', taskId: waiting.id }
        default: throw new Error(`Unexpected ${request.type}`)
      }
    })
    const { node } = await mount(port)
    expect([...node.querySelectorAll('.dshpa-today .dshpa-section h2')].map(heading => heading.firstChild?.textContent))
      .toEqual(['Needs your attention', 'Results', 'Other work'])
    expect(node.textContent).toContain(approval.recipient)
    expect(node.textContent).toContain(approval.preview)
    expect(node.textContent).toContain(approval.digest)
    await click(button(node, 'Approve exact action'))
    expect(port.mock.calls.map(([request]) => request)).toContainEqual({
      type: 'approval', requestId: approval.id, expectedVersion: approval.version, digest: approval.digest, decision: 'approve',
    })
    await click(button(node, 'View task'))
    expect(document.activeElement?.textContent).toBe(waiting.outcome)
    await fill(field(node, 'Your answer'), 'Use the approved source.')
    await click(button(node, 'Send answer'))
    expect(port.mock.calls.map(([request]) => request)).toContainEqual(expect.objectContaining({
      type: 'answer', taskId: waiting.id, expectedVersion: 1, referenceId: 'question-ref', text: 'Use the approved source.',
    }))
  })

  it('creates a project and a task bound to a native conversation and uses scoped controls', async () => {
    const newProject = { id: 'new-project', title: 'Research', purpose: 'Track the requested work.' }
    const created = task('new-task', { projectId: newProject.id, outcome: 'Inspect the source.' })
    let current = snapshot({ projects: [] })
    const port = vi.fn<InboxPort>(async request => {
      if (request.type === 'snapshot') return { ok: true, kind: 'snapshot', snapshot: current }
      if (request.type === 'create_project') {
        current = { ...current, projects: [newProject] }
        return { ok: true, kind: 'updated', projectId: newProject.id }
      }
      if (request.type === 'create_task') current = { ...current, tasks: [created] }
      if (request.type === 'start') current = { ...current, tasks: [{ ...created, status: 'running', runtime: 'active', version: 2 }] }
      if (request.type === 'pause') current = { ...current, tasks: [{ ...created, status: 'paused', runtime: 'inactive', version: 3 }] }
      if (request.type === 'resume') current = { ...current, tasks: [{ ...created, status: 'queued', version: 4 }] }
      if (request.type === 'cancel') current = { ...current, tasks: [{ ...created, status: 'cancelled', version: 5 }] }
      return { ok: true, kind: 'updated', taskId: created.id }
    })
    const { node, open } = await mount(port)
    await click(button(node, 'New project'))
    await fill(field(node, 'Project name'), newProject.title)
    await fill(field(node, 'Purpose'), newProject.purpose)
    await click(button(node, 'Create project'))
    await click(button(node, 'New task'))
    await fill(field(node, 'Conversation'), session.id)
    await fill(field(node, 'Requested outcome'), created.outcome)
    await click(button(node, 'Create task'))
    await click(button(node, 'Open conversation'))
    expect(open).toHaveBeenCalledWith(session.id, expect.any(AbortSignal))
    await click(button(node, 'Start'))
    expect(node.textContent).toContain('Your chat remains available while work runs.')
    await click(button(node, 'Pause'))
    await click(button(node, 'Resume'))
    await click(button(node, 'Cancel work'))
    const requests = port.mock.calls.map(([request]) => request)
    expect(requests).toContainEqual(expect.objectContaining({
      type: 'create_task', projectId: newProject.id, sessionId: session.id, outcome: created.outcome,
    }))
    expect(requests).toContainEqual(expect.objectContaining({ type: 'pause', taskId: created.id, expectedVersion: 2 }))
    expect(requests).toContainEqual(expect.objectContaining({ type: 'resume', taskId: created.id, expectedVersion: 3 }))
    expect(requests).toContainEqual(expect.objectContaining({ type: 'cancel', taskId: created.id, expectedVersion: 4 }))
    expect(node.textContent).toContain('Cancelled')
  })

  it('retains an in-flight draft across disconnect and rechecks without silently resending', async () => {
    const active = task('active', { status: 'running', runtime: 'active' })
    const redirectRequests: Extract<InboxRequest, { type: 'redirect' }>[] = []
    const signals: AbortSignal[] = []
    const first = Promise.withResolvers<InboxResponse>()
    const second = Promise.withResolvers<InboxResponse>()
    const port = vi.fn<InboxPort>(async (request, signal) => {
      if (request.type === 'snapshot') return { ok: true, kind: 'snapshot', snapshot: snapshot({ tasks: [active] }) }
      if (request.type !== 'redirect' || !signal) throw new Error('Unexpected request')
      redirectRequests.push(request)
      signals.push(signal)
      return redirectRequests.length === 1 ? first.promise : second.promise
    })
    const { node, carrier } = await mount(port)
    await click(taskButton(node, active.outcome))
    await fill(field(node, 'New direction'), 'Narrow to the scoped input.')
    await click(button(node, 'Redirect'))
    expect(redirectRequests).toHaveLength(1)
    await act(async () => carrier.change('disconnected:0'))
    expect(signals[0]?.aborted).toBe(true)
    expect(node.textContent).toContain('The request outcome is unknown.')
    expect(field(node, 'New direction').value).toBe('Narrow to the scoped input.')
    expect(button(node, 'Redirect').disabled).toBe(true)
    await act(async () => carrier.change('connected:2'))
    expect(redirectRequests).toHaveLength(1)
    expect(button(node, 'Redirect').disabled).toBe(false)
    await click(button(node, 'Redirect'))
    expect(redirectRequests[1]?.cursor).toBe(redirectRequests[0]?.cursor)
    await fill(field(node, 'New direction'), 'Keep this newer draft.')
    await act(async () => second.resolve({ ok: true, kind: 'updated', taskId: active.id }))
    await act(async () => first.resolve({ ok: true, kind: 'updated', taskId: active.id }))
    expect(field(node, 'New direction').value).toBe('Keep this newer draft.')
  })

  it('downloads exact scoped candidate bytes and waits for explicit acceptance', async () => {
    const artifact = { id: 'result-text', mediaType: 'text/plain', version: 1 }
    const candidate = task('candidate', { status: 'verifying', artifacts: [artifact], canAccept: true })
    let current = snapshot({ tasks: [candidate] })
    let wrongVersion = true
    const port = vi.fn<InboxPort>(async request => {
      if (request.type === 'snapshot') return { ok: true, kind: 'snapshot', snapshot: current }
      if (request.type === 'artifact') return {
        ok: true, kind: 'artifact', artifact: { ...artifact, version: wrongVersion ? 2 : 1, text: 'Exact result.' },
      }
      if (request.type === 'accept_result') {
        current = { ...current, tasks: [{ ...candidate, status: 'completed', verifiedAt, canAccept: false, version: 2 }] }
        return { ok: true, kind: 'updated', taskId: candidate.id }
      }
      throw new Error('Unexpected request')
    })
    const { node, save } = await mount(port)
    await click(taskButton(node, candidate.outcome))
    expect(node.textContent).toContain('Candidate result')
    expect(node.textContent).not.toContain('Verified result')
    await click(button(node, 'Download result-text'))
    expect(save).not.toHaveBeenCalled()
    expect(node.textContent).toContain('The artifact could not be downloaded.')
    wrongVersion = false
    await click(button(node, 'Download result-text'))
    expect(port.mock.calls.map(([request]) => request)).toContainEqual({
      type: 'artifact', taskId: candidate.id, artifactId: artifact.id,
    })
    expect(save).toHaveBeenCalledWith({ ...artifact, text: 'Exact result.' })
    await click(button(node, 'Accept result'))
    expect(port.mock.calls.map(([request]) => request)).toContainEqual({
      type: 'accept_result', taskId: candidate.id, expectedVersion: 1,
    })
    expect(node.textContent).toContain('Verified result')
  })

  it('keeps loaded task pages across refreshes and opens earlier tasks', async () => {
    const recent = task('recent', { outcome: 'Recent work' })
    const older = task('older', { outcome: 'Older work' })
    let refreshed = 0
    const port = vi.fn<InboxPort>(async request => {
      if (request.type === 'snapshot') {
        refreshed += 1
        return { ok: true, kind: 'snapshot', snapshot: snapshot({ tasks: [recent], tasksCursor: 'cursor-1' }) }
      }
      if (request.type === 'tasks_page') {
        expect(request.cursor).toBe('cursor-1')
        return { ok: true, kind: 'tasks_page', tasks: [older] }
      }
      throw new Error(`Unexpected ${request.type}`)
    })
    const { node } = await mount(port)
    expect([...node.querySelectorAll('.dshpa-task-row')].map(row => row.firstElementChild?.textContent))
      .toEqual(['Recent work'])
    await click(button(node, 'Load more'))
    expect(port.mock.calls.map(([request]) => request)).toContainEqual({ type: 'tasks_page', cursor: 'cursor-1' })
    const rows = () => [...node.querySelectorAll('.dshpa-task-row')].map(row => row.firstElementChild?.textContent)
    expect(rows()).toEqual(['Recent work', 'Older work'])
    expect([...node.querySelectorAll('button')].some(element => element.textContent === 'Load more')).toBe(false)

    // The control disappears once the last page is in; focus moves to the newest loaded row.
    expect(document.activeElement?.textContent).toContain('Older work')

    const before = refreshed
    await click(node.querySelector<HTMLButtonElement>('.dshpa-header-actions button')!)
    expect(refreshed).toBe(before + 1)
    expect(rows()).toEqual(['Recent work', 'Older work'])

    await click(taskButton(node, 'Older work'))
    expect(node.querySelector('.dshpa-detail-slot h2')?.textContent).toBe('Older work')
    expect(node.textContent).not.toContain('Select a task to inspect its exact state.')
  })

  it('returns from a task detail to its row and restores focus', async () => {
    const work = task('work', { outcome: 'Inspect the build' })
    const port = vi.fn<InboxPort>(async request => {
      if (request.type === 'snapshot') return { ok: true, kind: 'snapshot', snapshot: snapshot({ tasks: [work] }) }
      throw new Error(`Unexpected ${request.type}`)
    })
    const { node } = await mount(port)
    await click(taskButton(node, 'Inspect the build'))
    expect(node.querySelector('.dshpa-detail-slot h2')?.textContent).toBe('Inspect the build')
    await click(button(node, 'Back to list'))
    expect(node.querySelector('.dshpa-detail-slot h2')).toBeNull()
    expect(node.textContent).toContain('Select a task to inspect its status and available actions.')
    expect(document.activeElement?.textContent).toContain('Inspect the build')
  })

  it('preselects the only project and conversation when opening a new task', async () => {
    const created: InboxRequest[] = []
    const port = vi.fn<InboxPort>(async request => {
      if (request.type === 'snapshot') return { ok: true, kind: 'snapshot', snapshot: snapshot() }
      if (request.type === 'create_task') {
        created.push(request)
        return { ok: true, kind: 'updated', taskId: 'created-task' }
      }
      throw new Error(`Unexpected ${request.type}`)
    })
    const { node } = await mount(port)
    await click(button(node, 'New task'))
    expect(field(node, 'Project').value).toBe(project.id)
    expect(field(node, 'Conversation').value).toBe(session.id)
    await fill(field(node, 'Requested outcome'), 'Prepare the exact brief.')
    await click(button(node, 'Create task'))
    expect(created).toEqual([expect.objectContaining({ type: 'create_task', projectId: project.id, sessionId: session.id })])
  })

  it('labels each task row with its project', async () => {
    const other = { id: 'second-project', title: 'Second project', purpose: 'Other work.' }
    const port = vi.fn<InboxPort>(async request => {
      if (request.type === 'snapshot') {
        return { ok: true, kind: 'snapshot', snapshot: snapshot({
          projects: [project, other],
          tasks: [task('one'), task('two', { projectId: other.id })],
        }) }
      }
      throw new Error(`Unexpected ${request.type}`)
    })
    const { node } = await mount(port)
    const rows = [...node.querySelectorAll('.dshpa-task-row')]
    expect(rows.map(row => row.querySelector('small')?.textContent)).toEqual(['Workbench', 'Second project'])
  })

  it('stops polling while the panel is hidden and refreshes when it is shown', async () => {
    const reads: number[] = []
    const port = vi.fn<InboxPort>(async request => {
      if (request.type === 'snapshot') {
        reads.push(Date.now())
        return { ok: true, kind: 'snapshot', snapshot: snapshot() }
      }
      throw new Error(`Unexpected ${request.type}`)
    })
    vi.useFakeTimers()
    onTestFinished(() => {
      vi.useRealTimers()
      delete (document as { visibilityState?: string }).visibilityState
    })
    const { node } = await mount(port)
    expect(reads).toHaveLength(1)

    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
    await act(async () => { vi.advanceTimersByTime(9_000) })
    expect(reads).toHaveLength(1)

    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); })
    expect(reads).toHaveLength(2)
    expect(node.textContent).toContain('Personal Agent')
  })

  it('stops polling while the panel is switched away and refreshes when it returns', async () => {
    const reads: number[] = []
    let notify: ((entries: { isIntersecting: boolean }[]) => void) | undefined
    const observed: Element[] = []
    class FakeObserver {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) { notify = callback }
      observe(element: Element) { observed.push(element) }
      disconnect() { observed.length = 0 }
    }
    const previous = globalThis.IntersectionObserver
    Object.assign(globalThis, { IntersectionObserver: FakeObserver })
    onTestFinished(() => {
      Object.assign(globalThis, { IntersectionObserver: previous })
    })
    const port = vi.fn<InboxPort>(async request => {
      if (request.type === 'snapshot') {
        reads.push(Date.now())
        return { ok: true, kind: 'snapshot', snapshot: snapshot() }
      }
      throw new Error(`Unexpected ${request.type}`)
    })
    vi.useFakeTimers()
    onTestFinished(() => { vi.useRealTimers() })
    const { node } = await mount(port)
    expect(observed).toEqual([node.querySelector('.dshpa-inbox')])
    expect(reads).toHaveLength(1)

    await act(async () => { notify?.([{ isIntersecting: false }]) })
    await act(async () => { vi.advanceTimersByTime(9_000) })
    expect(reads).toHaveLength(1)

    await act(async () => { notify?.([{ isIntersecting: true }]) })
    expect(reads).toHaveLength(2)
  })

  it('reports an unreadable snapshot instead of claiming to load', async () => {
    const port = vi.fn<InboxPort>(async request => {
      if (request.type === 'snapshot') return { ok: false, code: 'resource_unavailable' }
      throw new Error(`Unexpected ${request.type}`)
    })
    const { node } = await mount(port)
    expect(node.textContent).toContain('Your work could not be read. Try again shortly.')
    expect(node.textContent).not.toContain('Reading your work…')
  })

  it('settles an interrupted submission as unknown instead of pending', async () => {
    const waiting = task('waiting', { status: 'waiting_approval' })
    const approval = {
      id: 'approval-2', taskId: waiting.id, version: 5, digest: 'a'.repeat(64), expiresAt: '2099-11-07T08:00:00.000Z',
      kind: 'publish', accountId: 'scoped-account', resourceRef: 'resource-1', recipient: 'exact-recipient',
      dataScope: ['approved-summary'], preview: 'Publish the verified summary.',
    }
    const port = vi.fn<InboxPort>(async (request, signal) => {
      if (request.type === 'snapshot') {
        return { ok: true, kind: 'snapshot', snapshot: snapshot({ tasks: [waiting], approvals: [approval] }) }
      }
      if (request.type === 'approval') {
        return new Promise<InboxResponse>((_, reject) => {
          signal?.addEventListener('abort', () => reject(new Error('aborted')))
        })
      }
      throw new Error(`Unexpected ${request.type}`)
    })
    const { node, carrier } = await mount(port)
    await click(button(node, 'Approve exact action'))
    expect(node.textContent).toContain('Submitting…')
    await act(async () => carrier.change('disconnected:2'))
    expect(node.textContent).toContain('Check the current status')
    expect(node.textContent).not.toContain('Submitting…')
  })

  it('drops preview bytes once the artifact version moves', async () => {
    const v1 = { id: 'brief', mediaType: 'text/markdown', version: 1 }
    const v2 = { ...v1, version: 2 }
    let version = 1
    const port = vi.fn<InboxPort>(async request => {
      if (request.type === 'snapshot') {
        const artifact = version === 1 ? v1 : v2
        return { ok: true, kind: 'snapshot', snapshot: snapshot({
          tasks: [task('candidate', { status: 'verifying', artifacts: [artifact], canAccept: true })],
        }) }
      }
      if (request.type === 'artifact') {
        expect(request.artifactId).toBe('brief')
        return { ok: true, kind: 'artifact', artifact: { ...v1, text: '# Brief v1' } }
      }
      throw new Error(`Unexpected ${request.type}`)
    })
    const { node } = await mount(port)
    await click(taskButton(node, 'Task candidate'))
    await click(button(node, 'Preview brief'))
    expect(node.querySelector('.dshpa-artifact-preview')?.textContent).toBe('# Brief v1')

    version = 2
    await click(node.querySelector<HTMLButtonElement>('.dshpa-header-actions button')!)
    expect(node.querySelector('.dshpa-artifact-preview')).toBeNull()
    expect(node.textContent).toContain('Version 2')
  })

  it('filters tasks by outcome and guides the first project', async () => {
    const alpha = task('alpha', { outcome: 'Draft the launch note' })
    const beta = task('beta', { outcome: 'Review the budget' })
    let current = snapshot({ tasks: [alpha, beta] })
    const port = vi.fn<InboxPort>(async request => {
      if (request.type === 'snapshot') return { ok: true, kind: 'snapshot', snapshot: current }
      throw new Error(`Unexpected ${request.type}`)
    })
    const { node } = await mount(port)
    const filter = node.querySelector<HTMLInputElement>('.dshpa-filter')!
    expect(filter.getAttribute('aria-label')).toBe('Search tasks')
    await fill(filter, 'budget')
    expect([...node.querySelectorAll('.dshpa-task-row')].map(row => row.firstElementChild?.textContent)).toEqual(['Review the budget'])
    await fill(filter, 'missing')
    expect(node.textContent).toContain('No task matches this search.')
    expect(node.querySelectorAll('.dshpa-task-row')).toHaveLength(0)

    current = snapshot({ projects: [], sessions: [session], tasks: [] })
    await click(node.querySelector<HTMLButtonElement>('.dshpa-header-actions button')!)
    expect(node.textContent).toContain('Start with a project')
    expect(node.querySelector('.dshpa-filter')).toBeNull()
    await click(button(node, 'New project'))
    expect(node.textContent).toContain('Project name')
  })

  it('reports submission progress, confirmation and refusal next to the approval', async () => {
    const waiting = task('waiting', { status: 'waiting_approval' })
    const approval = {
      id: 'approval-1', taskId: waiting.id, version: 4, digest: 'f'.repeat(64), expiresAt: '2099-11-07T08:00:00.000Z',
      kind: 'publish', accountId: 'scoped-account', resourceRef: 'resource-1', recipient: 'exact-recipient',
      dataScope: ['approved-summary'], preview: 'Publish the verified summary.',
    }
    const answers: ((value: InboxResponse) => void)[] = []
    const port = vi.fn<InboxPort>(async request => {
      if (request.type === 'snapshot') {
        return { ok: true, kind: 'snapshot', snapshot: snapshot({ tasks: [waiting], approvals: [approval] }) }
      }
      if (request.type === 'approval') return new Promise<InboxResponse>(resolve => { answers.push(resolve) })
      throw new Error(`Unexpected ${request.type}`)
    })
    const { node } = await mount(port)
    await click(button(node, 'Approve exact action'))
    expect(node.textContent).toContain('Submitting…')
    await act(async () => answers.shift()!({ ok: true, kind: 'updated', taskId: waiting.id }))
    expect(node.textContent).toContain('Confirmed')
    await click(button(node, 'Approve exact action'))
    await act(async () => answers.shift()!({ ok: false, code: 'version_conflict' }))
    expect(node.textContent).toContain('Not accepted')
    expect(node.textContent).toContain('The task changed. Review the refreshed status before submitting again.')
  })

  it('previews candidate text in place and keeps the selected detail ahead of management modules', async () => {
    const artifact = { id: 'brief', mediaType: 'text/markdown', version: 1 }
    const candidate = task('candidate', { status: 'verifying', artifacts: [artifact], canAccept: true })
    const port = vi.fn<InboxPort>(async request => {
      if (request.type === 'snapshot') return { ok: true, kind: 'snapshot', snapshot: snapshot({ tasks: [candidate] }) }
      if (request.type === 'artifact') return {
        ok: true, kind: 'artifact', artifact: { ...artifact, text: '# Brief\nBody.' },
      }
      throw new Error(`Unexpected ${request.type}`)
    })
    const { node, save } = await mount(port)
    await click(taskButton(node, candidate.outcome))
    await click(button(node, 'Preview brief'))
    expect(port.mock.calls.map(([request]) => request)).toContainEqual({
      type: 'artifact', taskId: candidate.id, artifactId: artifact.id,
    })
    expect(node.querySelector('.dshpa-artifact-preview')?.textContent).toBe('# Brief\nBody.')
    expect(save).not.toHaveBeenCalled()
    expect(node.textContent).toContain('Candidate result')
    const columns = node.querySelector('.dshpa-columns')!
    expect([...columns.children].map(child => child.className)).toEqual(['dshpa-today', 'dshpa-detail-slot', 'dshpa-work'])
    expect(node.querySelector('.dshpa-detail-slot .dshpa-detail')).not.toBeNull()
    expect(node.querySelector('.dshpa-work .dshpa-detail')).toBeNull()
  })

  it('reviews the exact skill revision and displays generated Markdown as literal text', async () => {
    const skillId = 'd0b056d3-cbaf-4f92-9eca-731396c64bc9'
    const digest = 'a'.repeat(64)
    const exact = { projectId: project.id, skillId, revision: 1, digest }
    const proof = (label: string) => ({ taskId: `task-${label}`, artifactId: `artifact-${label}`, taskVersion: 3,
      artifactVersion: 1, digest })
    let evaluation: boolean[] | null = null
    let active: number | null = null
    let accepted = 0
    const unsafe = '<img src=x onerror=alert(1)>'
    const port = vi.fn<InboxPort>(async request => {
      if (request.type === 'snapshot') return { ok: true, kind: 'snapshot', snapshot: snapshot() }
      const header = { skillId, latest: 1, active, selection: active ?? 0, name: 'Weekly recap' }
      if (request.type === 'skill_list') return skillResponseSchema.parse({
        ok: true, kind: 'skill_list', projectId: project.id, skills: [header],
      })
      if (request.type === 'skill_run') return skillResponseSchema.parse({
        ok: true, kind: 'skill_output', ...exact, runId: request.runId, text: unsafe, feedback: null,
      })
      if (request.type === 'skill_evaluate') evaluation = [true]
      if (request.type === 'skill_activate') active = 1
      if (request.type === 'skill_feedback') accepted = 1
      return skillResponseSchema.parse({ ok: true, kind: 'skill_revision', projectId: project.id,
        skill: { ...header, active, selection: active ?? 0 }, detail: {
          revision: 1, digest, evaluation, approved: active !== null, accepted, corrections: 0, rollbacks: 0,
          spec: { name: header.name, template: '## {{topic}}',
            inputSchema: { type: 'object', required: ['topic'], valueType: 'string', maxLength: 1024, additionalProperties: false },
            outputSchema: { type: 'string', mediaType: 'text/markdown', maxLength: 8192 },
            requiredCapabilities: ['render-markdown'], sources: [proof('one'), proof('two')],
            fixtures: [{ source: proof('test'), inputs: { topic: 'Held out' } }],
          },
        },
      })
    })
    const { node, carrier } = await mount(port)
    const skills = [...node.querySelectorAll('details')].find(item => item.querySelector('summary')?.textContent === 'Reviewed skills')!
    await act(async () => { skills.open = true; skills.dispatchEvent(new Event('toggle')) })
    await fill(field(skills, 'Choose a project'), project.id)
    await fill(field(skills, 'Choose a skill'), skillId)
    expect(button(skills, 'Approve and activate v1').disabled).toBe(true)
    await click(button(skills, 'Evaluate held-out examples'))
    expect(button(skills, 'Approve and activate v1').disabled).toBe(false)
    await click(button(skills, 'Approve and activate v1'))
    expect(port.mock.calls.map(([request]) => request)).toContainEqual({ type: 'skill_activate', ...exact, expectedSelection: 0 })
    await fill(field(skills, 'topic'), 'North')
    await click(button(skills, 'Run active revision'))
    expect(field(skills, 'Generated Markdown').value).toBe(unsafe)
    expect(skills.querySelector('img')).toBeNull()
    await click(button(skills, 'Accept output'))
    expect(skills.textContent).toContain('Accepted runs 1')
    await act(async () => carrier.change('disconnected:0'))
    expect(node.textContent).not.toContain('Weekly recap')
  })

  it('uses the native Connection endpoint and keeps English and Chinese dictionary keys paired', async () => {
    const call = vi.fn(async () => ({ ok: true as const, value: { ok: true, kind: 'snapshot', snapshot: snapshot() } }))
    const port = createInboxPort({ rpc: { call } })
    const signal = new AbortController().signal
    expect(await port({ type: 'snapshot' }, signal)).toMatchObject({ ok: true, kind: 'snapshot' })
    expect(call).toHaveBeenCalledWith('/api', 'dshpa/inbox', { type: 'snapshot' }, signal)
    expect(Object.keys(dictionaries.zh).sort()).toEqual(Object.keys(dictionaries.en).sort())
    const { node } = await mount(port, key => dictionaries.zh[key])
    expect(node.querySelector('h1')?.textContent).toBe('待办')
  })

  it('rejects malformed active memory records at the native transport boundary', async () => {
    const scope = { kind: 'profile' } as const
    const record = memoryRecord(scope, 'transport-memory', 'Scoped preference')
    const reply = { ok: true, kind: 'memory_records', confirmed: [record], inferred: [] } as const
    const call = vi.fn(async () => ({ ok: true as const, value: reply }))
    call.mockResolvedValueOnce({ ok: true, value: { ...reply, confirmed: [{ ...record, origin: 'inferred' }] } })
    call.mockResolvedValueOnce({ ok: true, value: { ...reply, confirmed: [{ ...record, validUntil: 'invalid-time' }] } })
    const port = createInboxPort({ rpc: { call } })
    const request = { type: 'memory_search', scope, query: '' } as const
    await expect(port(request)).rejects.toThrow('Inbox transport unavailable')
    await expect(port(request)).rejects.toThrow('Inbox transport unavailable')
    await expect(port(request)).resolves.toEqual(reply)
  })

  it('rejects malformed task pages and cursors at the native transport boundary', async () => {
    const item = task('paged')
    const page = { ok: true as const, kind: 'tasks_page' as const, tasks: [item] }
    const call = vi.fn(async () => ({ ok: true as const, value: page }))
    call.mockResolvedValueOnce({ ok: true, value: { ...page, tasks: [{ ...item, outcome: undefined }] } } as never)
    call.mockResolvedValueOnce({ ok: true, value: { ...page, nextCursor: 'x'.repeat(97) } } as never)
    call.mockResolvedValueOnce({ ok: true, value: { ok: true, kind: 'snapshot', snapshot: snapshot({ tasksCursor: 7 } as never) } } as never)
    const port = createInboxPort({ rpc: { call } })
    await expect(port({ type: 'tasks_page', cursor: 'cursor-1' })).rejects.toThrow('Inbox transport unavailable')
    await expect(port({ type: 'tasks_page', cursor: 'cursor-1' })).rejects.toThrow('Inbox transport unavailable')
    await expect(port({ type: 'snapshot' })).rejects.toThrow('Inbox transport unavailable')
    await expect(port({ type: 'tasks_page', cursor: 'cursor-1' })).resolves.toEqual(page)
  })

  it('refreshes an appended task when it is selected', async () => {
    const recent = task('recent', { outcome: 'Recent work' })
    const older = task('older', { outcome: 'Older work' })
    const port = vi.fn<InboxPort>(async request => {
      if (request.type === 'snapshot') {
        return { ok: true, kind: 'snapshot', snapshot: snapshot({ tasks: [recent], tasksCursor: 'cursor-1' }) }
      }
      if (request.type === 'tasks_page') return { ok: true, kind: 'tasks_page', tasks: [older] }
      if (request.type === 'task_inspect') {
        expect(request.taskId).toBe('older')
        return { ok: true, kind: 'task', task: { ...older, outcome: 'Older work updated', version: 2 } }
      }
      throw new Error(`Unexpected ${request.type}`)
    })
    const { node } = await mount(port)
    await click(button(node, 'Load more'))
    await click(taskButton(node, 'Older work'))
    expect(port.mock.calls.map(([request]) => request)).toContainEqual({ type: 'task_inspect', taskId: 'older' })
    expect(node.querySelector('.dshpa-detail-slot h2')?.textContent).toBe('Older work updated')
  })

  it('rejects malformed snapshot contents at the native transport boundary', async () => {
    const good = { ok: true as const, kind: 'snapshot' as const, snapshot: snapshot() }
    const call = vi.fn(async () => ({ ok: true as const, value: good as unknown }))
    call.mockResolvedValueOnce({ ok: true, value: { ...good, snapshot: snapshot({ tasks: [{ id: 'broken' }] as never }) } })
    call.mockResolvedValueOnce({ ok: true, value: { ...good, snapshot: snapshot({ projects: [null] as never }) } })
    call.mockResolvedValueOnce({ ok: true, value: { ...good, snapshot: snapshot({ approvals: [{ id: 'a', taskId: 't' }] as never }) } })
    const port = createInboxPort({ rpc: { call } })
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await expect(port({ type: 'snapshot' })).rejects.toThrow('Inbox transport unavailable')
    }
    await expect(port({ type: 'snapshot' })).resolves.toEqual(good)
  })

  it('keeps management panels mounted through a post-mutation refresh', async () => {
    const waiting = task('waiting', { status: 'waiting_approval' })
    const approval = {
      id: 'approval-keep', taskId: waiting.id, version: 2, digest: 'c'.repeat(64), expiresAt: '2099-11-07T08:00:00.000Z',
      kind: 'publish', accountId: 'scoped-account', resourceRef: 'resource-1', recipient: 'exact-recipient',
      dataScope: ['approved-summary'], preview: 'Publish the verified summary.',
    }
    let snapshotReads = 0
    const port = vi.fn<InboxPort>(async request => {
      if (request.type === 'snapshot') {
        snapshotReads += 1
        return { ok: true, kind: 'snapshot', snapshot: snapshot({
          mobileConfigured: true, tasks: [waiting], approvals: snapshotReads === 1 ? [approval] : [],
        }) }
      }
      if (request.type === 'mobile_devices') return { ok: true, kind: 'mobile_devices', available: true, devices: [] }
      if (request.type === 'mobile_pair') return { ok: true, kind: 'mobile_pair', origin: 'https://mobile.example.com',
        pairingCode: 'A'.repeat(43), expiresAt: '2099-12-31T00:00:00.000Z' }
      if (request.type === 'approval') return { ok: true, kind: 'updated', taskId: waiting.id }
      throw new Error(`Unexpected ${request.type}`)
    })
    const { node } = await mount(port)
    const nameField = [...node.querySelectorAll('label')].find(label => label.textContent?.startsWith('Device name'))
      ?.querySelector('input') as HTMLInputElement
    await fill(nameField, 'Charley phone')
    await click(button(node, 'Create pairing code'))
    expect(node.textContent).toContain('https://mobile.example.com')

    await click(button(node, 'Approve exact action'))
    expect(snapshotReads).toBeGreaterThan(1)
    // The pairing panel survived the refresh instead of unmounting and losing its code.
    expect(node.textContent).toContain('https://mobile.example.com')
  })

  it('settles an interrupted submission when the panel unmounts', async () => {
    const waiting = task('waiting', { status: 'waiting_approval' })
    const approval = {
      id: 'approval-unmount', taskId: waiting.id, version: 5, digest: 'b'.repeat(64), expiresAt: '2099-11-07T08:00:00.000Z',
      kind: 'publish', accountId: 'scoped-account', resourceRef: 'resource-1', recipient: 'exact-recipient',
      dataScope: ['approved-summary'], preview: 'Publish the verified summary.',
    }
    const port = vi.fn<InboxPort>(async (request, signal) => {
      if (request.type === 'snapshot') {
        return { ok: true, kind: 'snapshot', snapshot: snapshot({ tasks: [waiting], approvals: [approval] }) }
      }
      if (request.type === 'approval') {
        return new Promise<InboxResponse>((_, reject) => {
          signal?.addEventListener('abort', () => reject(new Error('aborted')))
        })
      }
      throw new Error(`Unexpected ${request.type}`)
    })
    const memory = createInboxMemory()
    const carrier = connection()
    const node = document.createElement('div')
    document.body.append(node)
    const render = async () => {
      const root = createRoot(node)
      await act(async () => root.render(<Inbox t={t} port={port} connection={carrier.source} openSession={async () => true} memory={memory} />))
      return root
    }
    const first = await render()
    await click(button(node, 'Approve exact action'))
    expect(node.textContent).toContain('Submitting…')
    await act(async () => first.unmount())

    const second = await render()
    expect(node.textContent).toContain('Check the current status')
    expect(node.textContent).not.toContain('Submitting…')
    await act(async () => second.unmount())
    node.remove()
    onTestFinished(() => {})
  })

  it('contributes the native main and sidebar entries without installing a chat replacement', () => {
    const register = vi.fn(() => () => {})
    const localeRegister = vi.fn(() => () => {})
    const ctx = {
      effect(install: () => Iterable<() => void>) { for (const _ of install()) { /* Install test dictionaries. */ } },
      locale: { register: localeRegister, bind: () => t },
      connection: {},
      slots: { inject: (_slot: string, install: () => void) => install(), register },
    } as unknown as Parameters<typeof apply>[0]
    apply(ctx)
    expect(register).toHaveBeenCalledTimes(2)
    expect(register).toHaveBeenNthCalledWith(1, expect.objectContaining({ name: 'main', key: 'dshpa-today' }), expect.any(Function))
    expect(register).toHaveBeenNthCalledWith(2, expect.objectContaining({ name: 'sidebar.panellist', id: 'dshpa-today' }), expect.any(Function))
    expect(localeRegister).toHaveBeenCalledWith('dshpa.inbox', 'en', dictionaries.en)
    expect(localeRegister).toHaveBeenCalledWith('dshpa.inbox', 'zh', dictionaries.zh)
  })
})
