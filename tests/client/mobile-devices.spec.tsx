// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest'
import { dictionaries, type Translate } from '../../packages/personal-agent/src/client/copy.ts'
import { MobileDevices } from '../../packages/personal-agent/src/client/mobile-devices.tsx'
import type { InboxPort, InboxRequest, InboxResponse, MobileDeviceSummary } from '../../packages/personal-agent/src/inbox/protocol.ts'

beforeAll(() => Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }))

const t: Translate = key => dictionaries.en[key]
const code = 'A'.repeat(43)
const device: MobileDeviceSummary = {
  deviceId: 'device-one', label: 'Charley phone', state: 'active',
  expiresAt: '2026-12-31T00:00:00.000Z', enrolledAt: '2026-11-01T00:00:00.000Z',
}

async function mount(port: InboxPort) {
  const node = document.createElement('div')
  document.body.append(node)
  const root = createRoot(node)
  await act(async () => root.render(<MobileDevices port={port} t={t} />))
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

function input(node: ParentNode, name: string): HTMLInputElement {
  const label = [...node.querySelectorAll('label')].find(item => item.textContent?.startsWith(name))
  const result = label?.querySelector('input')
  if (!result) throw new Error(`Missing field ${name}`)
  return result as HTMLInputElement
}

async function click(element: HTMLElement) {
  await act(async () => { element.click() })
}

async function fill(element: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(element, value)
    element.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

function devicesPort(requests: InboxRequest[], reply: (request: InboxRequest) => InboxResponse, available = true): InboxPort {
  const devices: readonly MobileDeviceSummary[] = [device]
  return async (request: InboxRequest, signal?: AbortSignal) => {
    void signal
    requests.push(request)
    if (request.type === 'mobile_devices') return { ok: true, kind: 'mobile_devices', available, devices } as InboxResponse
    return reply(request)
  }
}

describe('mobile access panel', () => {
  it('lists enrolled devices and revokes one', async () => {
    const requests: InboxRequest[] = []
    const node = await mount(devicesPort(requests, () => ({ ok: true, kind: 'mobile_devices', available: true, devices: [] })))
    expect(requests[0]).toEqual({ type: 'mobile_devices' })
    expect(node.textContent).toContain('Charley phone')
    expect(node.textContent).toContain('Active')

    await click(button(node, 'Revoke'))
    expect(requests).toContainEqual({ type: 'mobile_revoke', deviceId: device.deviceId })
    expect(node.textContent).not.toContain('Charley phone')
  })

  it('shows a one-use code and hides it again', async () => {
    const requests: InboxRequest[] = []
    const node = await mount(devicesPort(requests, () => ({
      ok: true, kind: 'mobile_pair', origin: 'https://mobile.example.com', pairingCode: code,
      expiresAt: '2026-12-31T00:00:00.000Z',
    })))
    await fill(input(node, 'Device name'), 'Charley phone')
    await click(button(node, 'Create pairing code'))
    expect(requests).toContainEqual({ type: 'mobile_pair', label: 'Charley phone' })
    expect(input(node, 'One-use pairing code').value).toBe(code)
    expect(node.textContent).toContain('https://mobile.example.com')
    await click(button(node, 'Hide code'))
    expect(node.textContent).not.toContain(code)
  })

  it('does not claim the listener is unavailable before the first read', async () => {
    let settle: ((response: InboxResponse) => void) | undefined
    const port: InboxPort = async request => {
      if (request.type === 'mobile_devices') {
        return new Promise<InboxResponse>(resolve => { settle = resolve })
      }
      throw new Error(`Unexpected ${request.type}`)
    }
    const node = await mount(port)
    expect(node.textContent).not.toContain('The mobile listener is unavailable.')
    await act(async () => settle?.({ ok: true, kind: 'mobile_devices', available: false, devices: [] }))
    expect(node.textContent).toContain('The mobile listener is unavailable.')
  })

  it('reports an unavailable listener', async () => {
    const node = await mount(devicesPort([], () => ({ ok: true, kind: 'mobile_devices', available: true, devices: [] }), false))
    expect(node.textContent).toContain('The mobile listener is unavailable.')
    expect(button(node, 'Create pairing code').disabled).toBe(true)
  })
})
