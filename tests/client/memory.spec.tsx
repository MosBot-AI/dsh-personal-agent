// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest'
import { dictionaries, type Translate } from '../../packages/personal-agent/src/client/copy.ts'
import { PersonalMemory } from '../../packages/personal-agent/src/client/memory.tsx'
import type { InboxPort, InboxRequest, InboxResponse } from '../../packages/personal-agent/src/inbox/protocol.ts'

beforeAll(() => Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }))

const t: Translate = key => dictionaries.en[key]
const at = '2026-11-07T08:00:00.000Z'
const record = {
  id: 'memory-one', ownerId: 'owner', profileId: 'profile', scope: { kind: 'profile' as const },
  value: { kind: 'fact' as const, text: 'Prefers concise updates.' }, state: 'active' as const,
  revision: 1, confidence: 0.9, validFrom: at, sourceEventIds: ['source-one'], origin: 'explicit' as const,
}

async function mount(port: InboxPort) {
  const node = document.createElement('div')
  document.body.append(node)
  const root = createRoot(node)
  await act(async () => root.render(<PersonalMemory t={t} port={port} projects={[]} tasks={[]}
    connectionKey="connected:1" currentConnection={() => 'connected:1'} readable writable />))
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

async function click(element: HTMLButtonElement) {
  await act(async () => { element.click() })
}

function listPort(requests: InboxRequest[], forget: InboxResponse): InboxPort {
  return async request => {
    requests.push(request)
    if (request.type === 'memory_search') return { ok: true, kind: 'memory_records', confirmed: [record], inferred: [] }
    if (request.type === 'memory_forget') return forget
    throw new Error(`Unexpected ${request.type}`)
  }
}

describe('personal memory panel', () => {
  it('lists the scoped records and forgets one with its exact revision', async () => {
    const requests: InboxRequest[] = []
    const node = await mount(listPort(requests, { ok: true, kind: 'memory_change', state: 'completed', recordId: record.id, revision: 2 }))
    await click(button(node, 'List recent memories'))
    expect(requests[0]).toEqual({ type: 'memory_search', scope: { kind: 'profile' }, query: '' })
    expect(node.textContent).toContain('Prefers concise updates.')
    expect(node.textContent).toContain('Confirmed memories')

    await click(button(node, 'Forget memory'))
    expect(node.textContent).toContain('Confirm that this memory should be excluded from future recall.')
    await click(button(node, 'Confirm forget'))
    const forget = requests.find(request => request.type === 'memory_forget')
    expect(forget).toMatchObject({ type: 'memory_forget', recordId: record.id, expectedRevision: 1 })
    expect(forget && 'commandId' in forget ? forget.commandId : '').toMatch(/^[a-f0-9]{32}$/u)
    expect(node.textContent).toContain('Memory change saved.')
  })

  it('keeps an open draft when another read runs', async () => {
    const requests: InboxRequest[] = []
    const node = await mount(listPort(requests, { ok: true, kind: 'memory_change', state: 'completed', recordId: record.id, revision: 2 }))
    await click(button(node, 'Remember a fact'))
    const textarea = node.querySelector('textarea')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(textarea, 'Prefers short meetings.')
      textarea.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await click(button(node, 'List recent memories'))
    expect(node.querySelector('textarea')?.value).toBe('Prefers short meetings.')
    expect(node.textContent).toContain('Save memory')
  })

  it('reports a stale revision instead of claiming the forget succeeded', async () => {
    const requests: InboxRequest[] = []
    const node = await mount(listPort(requests, { ok: false, code: 'version_conflict' }))
    await click(button(node, 'List recent memories'))
    await click(button(node, 'Forget memory'))
    await click(button(node, 'Confirm forget'))
    expect(node.textContent).toContain('This memory changed. Inspect its current revision before submitting again.')
    expect(node.textContent).not.toContain('Memory change saved.')
  })
})
