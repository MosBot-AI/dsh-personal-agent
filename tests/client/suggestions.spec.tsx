// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest'
import { dictionaries, type Translate } from '../../packages/personal-agent/src/client/copy.ts'
import { Suggestions } from '../../packages/personal-agent/src/client/suggestions.tsx'
import type { InboxPort, InboxRequest, InboxResponse, InboxSnapshot } from '../../packages/personal-agent/src/inbox/protocol.ts'

beforeAll(() => Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }))

const t: Translate = key => dictionaries.en[key]
const snapshot = {
  workerConfigured: true, sessions: [], tasks: [], approvals: [],
  projects: [{ id: 'goal-one', title: 'Ship the alpha', purpose: 'Ship it.', kind: 'goal' }],
} as unknown as InboxSnapshot

function state(useful: number, prepared = 0): InboxResponse {
  return { ok: true, kind: 'proactive_state',
    policy: { version: 1, mode: 'observe', timeZone: 'Asia/Shanghai', quietHours: null, urgentRules: [] },
    candidates: [], rules: [{
      id: 'rule-one', version: 3, current: true, mode: 'observe',
      draft: { title: 'Watch the release thread', projectId: 'goal-one', taskId: 'task-one',
        sourceInstanceId: 'source-one', accountId: 'account-one', threadId: 'thread-one', query: 'release' },
      evidence: { useful, reviewed: 20, prepared }, replay: { examined: 10, matched: 4 },
    }] } as unknown as InboxResponse
}

async function mount(port: InboxPort) {
  const node = document.createElement('div')
  document.body.append(node)
  const root = createRoot(node)
  await act(async () => root.render(<Suggestions snapshot={snapshot} port={port} t={t}
    current={() => true} writable refresh={() => {}} />))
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

describe('proactive suggestions panel', () => {
  it('loads rules and grants observation to preparation only with enough evidence', async () => {
    const requests: InboxRequest[] = []
    const port: InboxPort = async request => {
      requests.push(request)
      if (request.type === 'proactive_state') return state(15)
      if (request.type === 'proactive_mode') return state(15)
      throw new Error(`Unexpected ${request.type}`)
    }
    const node = await mount(port)
    await click(button(node, 'Load proactive rules'))
    expect(requests[0]).toEqual({ type: 'proactive_state' })
    expect(node.textContent).toContain('Watch the release thread')
    expect(node.textContent).toContain('4 / 10')

    const prepare = button(node, 'Grant source read and prepare privately')
    expect(prepare.disabled).toBe(false)
    expect(button(node, 'Grant local brief notices').disabled).toBe(true)
    await click(prepare)
    expect(requests).toContainEqual({ type: 'proactive_mode', ruleId: 'rule-one', expectedVersion: 3,
      mode: 'prepare', grant: 'read_source' })
  })

  it('keeps preparation unavailable when the useful ratio is too low', async () => {
    const port: InboxPort = async request => {
      if (request.type === 'proactive_state') return state(5)
      throw new Error(`Unexpected ${request.type}`)
    }
    const node = await mount(port)
    await click(button(node, 'Load proactive rules'))
    expect(button(node, 'Grant source read and prepare privately').disabled).toBe(true)
  })
})
