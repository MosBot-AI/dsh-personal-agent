// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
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

function pinnedThemeClient(): string | undefined {
  const store = fileURLToPath(new URL('../../node_modules/.pnpm/', import.meta.url))
  if (!existsSync(store)) return undefined
  const directory = readdirSync(store).find(name => name.startsWith('@deepseek-ai+dsh-client-ui-theme@'))
  const file = directory === undefined ? undefined
    : `${store}${directory}/node_modules/@deepseek-ai/dsh-client-ui-theme/lib/client.js`
  return file !== undefined && existsSync(file) ? readFileSync(file, 'utf8') : undefined
}

describe('pinned host token coverage', () => {
  it('declares every alias the panel relies on, or supplies a themed fallback', () => {
    const host = pinnedThemeClient()
    if (host === undefined) return // The pinned theme package is absent in this install.
    const used = [...new Set(inboxStyles.match(/--dsw-alias-[\w-]+/gu) ?? [])]
    expect(used.length).toBeGreaterThan(0)
    const declared = (token: string) => (host.match(new RegExp(`${token}\\s*:`, 'gu')) ?? []).length >= 2
    const everyUseHasFallback = (token: string) => {
      const uses = inboxStyles.match(new RegExp(`var\\(${token}([^)]*)\\)`, 'gu')) ?? []
      return uses.length > 0 && uses.every(use => use.includes(','))
    }
    const unbacked = used.filter(token => !declared(token) && !everyUseHasFallback(token))
    expect(unbacked, `Tokens missing from the pinned host without a fallback: ${unbacked.join(', ')}`).toEqual([])
  })
})

describe('Today layout contract', () => {
  it('keeps the narrow order list, detail, management', () => {
    expect(inboxStyles).toMatch(/grid-template-areas:\s*"today"\s*"detail"\s*"work"/u)
  })

  it('puts the detail above management in the wide two-column layout', () => {
    expect(inboxStyles).toMatch(/grid-template-areas:\s*"today detail"\s*"today work"/u)
    expect(inboxStyles).toMatch(/grid-template-rows:\s*auto 1fr/u)
  })

  it('collapses an empty detail slot instead of leaving a gap', () => {
    expect(inboxStyles).toMatch(/\.dshpa-detail-slot:empty\s*\{\s*display:\s*none/u)
  })

  it('switches layout by the panel container, not the viewport', () => {
    expect(inboxStyles).toMatch(/@container dshpa-inbox \(min-width: 680px\)/u)
    expect(inboxStyles).not.toMatch(/@media \(min-width:/u)
  })
})
