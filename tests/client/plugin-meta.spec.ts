// @vitest-environment node
import { readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = fileURLToPath(new URL('../../packages/personal-agent/', import.meta.url))
const manifest = JSON.parse(readFileSync(`${root}package.json`, 'utf8')) as {
  description?: string
  exports: Record<string, string>
  files: readonly string[]
}
const readJson = (file: string) => JSON.parse(readFileSync(`${root}${file}`, 'utf8')) as {
  meta?: { title?: string; description?: string }
}

/** Plugin Manager reads these resources without loading plugin code. */
describe('plugin display metadata', () => {
  it('exports the locale resources and an icon', () => {
    expect(manifest.exports['./locale/*.json']).toBe('./locale/*.json')
    expect(manifest.exports['./icon']).toBe('./icon.svg')
    expect(manifest.files).toContain('icon.svg')
    expect(manifest.files).toContain('locale')
  })

  it('describes the plugin in English and Chinese', () => {
    expect(manifest.description?.trim()).not.toBe('')
    for (const file of ['locale/en.json', 'locale/zh.json']) {
      const meta = readJson(file).meta
      expect(meta?.title?.trim(), file).not.toBe('')
      expect(meta?.description?.trim(), file).not.toBe('')
    }
    expect(readJson('locale/en.json').meta?.title).not.toBe(readJson('locale/zh.json').meta?.title)
  })

  it('keeps the icon inside the documented format and size limits', () => {
    const icon = readFileSync(`${root}icon.svg`, 'utf8')
    expect(icon.trimStart().startsWith('<svg')).toBe(true)
    expect(icon).toContain('xmlns="http://www.w3.org/2000/svg"')
    expect(icon).toContain('viewBox=')
    expect(statSync(`${root}icon.svg`).size).toBeLessThanOrEqual(256 * 1024)
  })
})
