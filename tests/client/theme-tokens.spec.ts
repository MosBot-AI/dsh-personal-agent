// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { inboxStyles } from '../../packages/personal-agent/src/client/styles.ts'

/**
 * The Today panel must read as part of the DSH shell. These checks keep the
 * stylesheet token-driven so a later edit cannot silently reintroduce an
 * independent palette or a theme switch the host does not own.
 */
const literalColor = /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/iu

const requiredTokens = [
  '--dsw-alias-bg-base',
  '--dsw-alias-card-fill',
  '--dsw-alias-border-l3',
  '--dsw-alias-label-primary',
  '--dsw-alias-label-secondary',
  '--dsw-alias-interactive-bg-hover',
  '--dsw-alias-state-business-primary',
  '--dsw-alias-state-error-primary',
  '--dsw-alias-state-success-primary',
  '--dsw-alias-button-primary-fill',
  '--dsw-focus-ring-color',
  '--dsw-focus-ring-width',
] as const

describe('Today theme usage', () => {
  it('colors only through host alias tokens', () => {
    expect(inboxStyles).not.toMatch(literalColor)
    for (const token of requiredTokens) expect(inboxStyles).toContain(`var(${token}`)
  })

  it('uses host radii and the host focus ring instead of its own geometry', () => {
    expect(inboxStyles).toMatch(/border-radius:\s*var\(--dsw-radius-/u)
    expect(inboxStyles).toMatch(/outline:\s*var\(--dsw-focus-ring-width/u)
    expect(inboxStyles).not.toMatch(/outline:\s*\d/u)
  })

  it('lets the host own the palette and the panel own only its layout', () => {
    expect(inboxStyles).not.toMatch(/prefers-color-scheme/u)
    expect(inboxStyles).not.toMatch(/data-ds-dark-theme/u)
    expect(inboxStyles).toMatch(/container:\s*dshpa-inbox \/ inline-size/u)
    expect(inboxStyles).toMatch(/@container dshpa-inbox \(min-width: 680px\)/u)
  })

  it('keeps focus visible for keyboard users across controls and the preview region', () => {
    expect(inboxStyles).toMatch(/:is\(a,button,input,select,textarea,summary,\.dshpa-artifact-preview\):focus-visible/u)
  })
})
