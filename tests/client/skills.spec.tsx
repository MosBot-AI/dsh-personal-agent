// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest'
import { dictionaries, type Translate } from '../../packages/personal-agent/src/client/copy.ts'
import { ReviewedSkills } from '../../packages/personal-agent/src/client/skills.tsx'
import { projectIdSchema } from '../../packages/personal-agent/src/domain/model.ts'
import { skillResponseSchema } from '../../packages/personal-agent/src/context/skill-contract.ts'
import type { InboxPort, InboxRequest } from '../../packages/personal-agent/src/inbox/protocol.ts'

beforeAll(() => Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }))

const t: Translate = key => dictionaries.en[key]
const projectId = projectIdSchema.parse('skills-project')
const project = { id: projectId, title: 'Briefing', purpose: 'Produce briefs.' }
const digest = 'a'.repeat(64)
const skillId = '3f0f5a8e-0d43-4a34-9a49-7f0b8f0b3b11'
const proof = (taskId: string, artifactId: string) => ({
  taskId, artifactId, taskVersion: 2, artifactVersion: 1, digest,
})
const spec = {
  name: 'Brief generator',
  template: '## {{topic}}',
  inputSchema: { type: 'object' as const, required: ['topic'], valueType: 'string' as const,
    maxLength: 1024 as const, additionalProperties: false as const },
  outputSchema: { type: 'string' as const, mediaType: 'text/markdown' as const, maxLength: 8192 as const },
  requiredCapabilities: ['render-markdown'] as ['render-markdown'],
  sources: [proof('source-one', 'artifact-one'), proof('source-two', 'artifact-two')],
  fixtures: [{ source: proof('fixture-one', 'artifact-three'), inputs: { topic: 'North' } }],
}
const header = { skillId, latest: 2, active: 2, selection: 1, name: 'Brief generator' }
function parsed(value: unknown) { return skillResponseSchema.parse(value) }
const detail = { revision: 2, digest, spec, evaluation: [true], approved: false, accepted: 1, corrections: 0, rollbacks: 0 }

async function mount(port: InboxPort, requests: InboxRequest[], chooseTask = vi.fn()) {
  const node = document.createElement('div')
  document.body.append(node)
  const root = createRoot(node)
  const open = async () => {
    await act(async () => root.render(<ReviewedSkills projects={[project]} tasks={[]} port={port} t={t}
      current={() => true} chooseTask={chooseTask} />))
    const details = node.querySelector('details')!
    await act(async () => {
      details.open = true
      details.dispatchEvent(new Event('toggle'))
    })
  }
  await open()
  onTestFinished(async () => {
    await act(async () => root.unmount())
    node.remove()
  })
  return { node, requests, chooseTask }
}

async function choose(element: HTMLSelectElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set?.call(element, value)
    element.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

async function click(element: HTMLButtonElement) {
  await act(async () => { element.click() })
}

function button(node: ParentNode, name: string): HTMLButtonElement {
  const result = [...node.querySelectorAll('button')].find(item => item.textContent?.trim() === name)
  if (!result) throw new Error(`Missing button ${name}`)
  return result as HTMLButtonElement
}

function selectByLabel(node: ParentNode, label: string): HTMLSelectElement {
  const element = [...node.querySelectorAll('label')].find(item => item.textContent?.trim().startsWith(label))
    ?.querySelector('select')
  if (!element) throw new Error(`Missing select ${label}`)
  return element as HTMLSelectElement
}

function port(requests: InboxRequest[]): InboxPort {
  return async request => {
    requests.push(request)
    if (request.type === 'skill_list') return parsed({ ok: true, kind: 'skill_list', projectId, skills: [header] })
    if (request.type === 'skill_inspect') return parsed({ ok: true, kind: 'skill_revision', projectId, skill: header, detail })
    if (request.type === 'skill_activate') return parsed({ ok: true, kind: 'skill_revision', projectId,
      skill: { ...header, active: 2 }, detail: { ...detail, approved: true } })
    throw new Error(`Unexpected ${request.type}`)
  }
}

describe('reviewed skills panel', () => {
  it('loads a project, inspects the active revision and activates a passing one', async () => {
    const requests: InboxRequest[] = []
    const { node } = await mount(port(requests), requests)
    expect(node.querySelector('details')?.className).toContain('dshpa-knowledge')
    await choose(selectByLabel(node, 'Choose a project'), project.id)
    expect(requests).toContainEqual({ type: 'skill_list', projectId })

    await choose(selectByLabel(node, 'Choose a skill'), skillId)
    expect(requests).toContainEqual({ type: 'skill_inspect', projectId, skillId, revision: 2 })
    expect(node.textContent).toContain('## {{topic}}')
    expect(node.textContent).toContain(digest)

    await click(button(node, 'Approve and activate v2'))
    expect(requests).toContainEqual({ type: 'skill_activate', projectId, skillId, revision: 2,
      digest, expectedSelection: 1 })
    expect([...node.querySelectorAll('button')].some(item => item.textContent?.trim() === 'Approve and activate v2')).toBe(false)
    expect(node.textContent).toContain('Active')
  })

  it('refuses to activate a revision whose evaluation failed', async () => {
    const requests: InboxRequest[] = []
    const failing: InboxPort = async request => {
      requests.push(request)
      if (request.type === 'skill_list') return parsed({ ok: true, kind: 'skill_list', projectId, skills: [header] })
      if (request.type === 'skill_inspect') return parsed({ ok: true, kind: 'skill_revision', projectId,
        skill: header, detail: { ...detail, evaluation: [false] } })
      throw new Error(`Unexpected ${request.type}`)
    }
    const { node } = await mount(failing, requests)
    await choose(selectByLabel(node, 'Choose a project'), project.id)
    await choose(selectByLabel(node, 'Choose a skill'), skillId)
    expect(button(node, 'Approve and activate v2').disabled).toBe(true)
  })
})
