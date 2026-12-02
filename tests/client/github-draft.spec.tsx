// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest'
import { dictionaries, type Translate } from '../../packages/personal-agent/src/client/copy.ts'
import { GitHubDraft } from '../../packages/personal-agent/src/client/github-draft.tsx'
import type { InboxPort, InboxRequest, InboxResponse, InboxTask } from '../../packages/personal-agent/src/inbox/protocol.ts'

beforeAll(() => Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }))

const t: Translate = key => dictionaries.en[key]
const digest = 'b'.repeat(64)
const payload = {
  draft: true as const,
  repository: { id: 42, owner: 'TestOrg', name: 'DedicatedTest' },
  operationId: 'operation-one', base: 'main', baseSha: 'c'.repeat(40), head: 'dshpa/test', headSha: 'd'.repeat(40),
  path: 'notes/release.md', title: 'Release note', body: 'Body', content: '# Note', contentDigest: digest, preparedAt: '2026-11-07T08:00:00.000Z',
}
function draft(overrides: Partial<{ approval: string; effect: string; revoked: boolean; receipt: string }> = {}) {
  return { payload, revoked: false, digest, approval: 'approved', effect: 'authorized', ...overrides }
}
function queued(status: InboxTask['status'] = 'queued'): InboxTask {
  return { id: 'task-one', projectId: 'project-one', sessionId: 'session-one', outcome: 'Write the note',
    status, runtime: 'inactive', version: 3, artifacts: [], deliveries: [] }
}

async function mount(task: InboxTask, port: InboxPort, writable = true) {
  const node = document.createElement('div')
  document.body.append(node)
  const root = createRoot(node)
  await act(async () => root.render(<GitHubDraft task={task} port={port} t={t} readable writable
    current={() => true} refresh={() => {}} />))
  onTestFinished(async () => {
    await act(async () => root.unmount())
    node.remove()
  })
  return node
}

function button(node: ParentNode, name: string): HTMLButtonElement {
  const result = [...node.querySelectorAll('button')].find(item => item.textContent?.trim() === name)
  if (!result) throw new Error(`Missing button ${name}`)
  return result as HTMLButtonElement
}

function field(node: ParentNode, label: string): HTMLInputElement | HTMLTextAreaElement {
  const element = [...node.querySelectorAll('label')].find(item => item.textContent?.trim().startsWith(label))
    ?.querySelector('input,textarea')
  if (!element) throw new Error(`Missing field ${label}`)
  return element as HTMLInputElement | HTMLTextAreaElement
}

async function click(element: HTMLButtonElement) {
  await act(async () => { element.click() })
}

async function fill(element: HTMLInputElement | HTMLTextAreaElement, value: string) {
  await act(async () => {
    const prototype = Object.getPrototypeOf(element)
    Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(element, value)
    element.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

describe('GitHub draft panel', () => {
  it('prepares the exact draft with a generated command id', async () => {
    const requests: InboxRequest[] = []
    const port: InboxPort = async request => {
      requests.push(request)
      if (request.type === 'github_draft_prepare') {
        return { ok: true, kind: 'github_draft', draft: draft({ approval: 'pending', effect: 'none' }) } as InboxResponse
      }
      throw new Error(`Unexpected ${request.type}`)
    }
    const node = await mount(queued(), port)
    const form = node.querySelector('form')!
    await fill(field(node, 'Draft pull request title'), 'Release note')
    await fill(field(node, 'Draft pull request body'), 'Body')
    await fill(field(node, 'New Markdown file content'), '# Note')
    await act(async () => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
    const prepare = requests.find(request => request.type === 'github_draft_prepare')
    expect(prepare).toMatchObject({ type: 'github_draft_prepare', taskId: 'task-one', expectedVersion: 3,
      draft: { title: 'Release note', body: 'Body', content: '# Note' } })
    expect(prepare && 'commandId' in prepare ? prepare.commandId : '').toMatch(/^[a-f0-9]{32}$/u)
    expect(node.textContent).toContain(digest)
    expect(node.textContent).toContain('operation-one')
  })

  it('publishes only an authorized draft while the task runs', async () => {
    const requests: InboxRequest[] = []
    const port: InboxPort = async request => {
      requests.push(request)
      if (request.type === 'github_draft_inspect') {
        return { ok: true, kind: 'github_draft', draft: draft() } as InboxResponse
      }
      if (request.type === 'github_draft_dispatch') {
        return { ok: true, kind: 'github_draft', draft: draft({ receipt: 'receipt-one' }) } as InboxResponse
      }
      throw new Error(`Unexpected ${request.type}`)
    }
    const node = await mount(queued('running'), port)
    await click(button(node, 'Refresh draft status'))
    expect(requests).toContainEqual({ type: 'github_draft_inspect', taskId: 'task-one' })

    await click(button(node, 'Publish approved test draft'))
    expect(requests).toContainEqual({ type: 'github_draft_dispatch', taskId: 'task-one',
      operationId: 'operation-one', expectedVersion: 3 })
    expect(node.textContent).toContain('receipt-one')
  })

  it('keeps publication disabled while the task is still queued', async () => {
    const port: InboxPort = async request => {
      if (request.type === 'github_draft_inspect') {
        return { ok: true, kind: 'github_draft', draft: draft() } as InboxResponse
      }
      throw new Error(`Unexpected ${request.type}`)
    }
    const node = await mount(queued(), port)
    await click(button(node, 'Refresh draft status'))
    expect([...node.querySelectorAll('button')].some(item => item.textContent?.trim() === 'Publish approved test draft')).toBe(true)
    expect(button(node, 'Publish approved test draft').disabled).toBe(true)
  })
})
