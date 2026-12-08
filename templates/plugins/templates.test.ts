import { describe, expect, it } from 'vitest'

import { STYLE_BAND_COUNTS } from '../src/shared/constants.ts'
import {
  TEMPLATE_SOURCE_URL,
  TEMPLATE_STYLES,
  rewriteTemplateUrl,
  templateOutputName,
} from './templates.ts'

describe('TEMPLATE_STYLES', () => {
  it('builds a template for every style the editor offers', () => {
    expect(TEMPLATE_STYLES).toEqual(Object.keys(STYLE_BAND_COUNTS))
  })
})

describe('rewriteTemplateUrl', () => {
  it('maps a template page to its source page', () => {
    expect(rewriteTemplateUrl('/templates/orbital.html')).toBe(
      `${TEMPLATE_SOURCE_URL}/orbital/index.html`,
    )
  })

  it('keeps the query string', () => {
    expect(rewriteTemplateUrl('/templates/orbital.html?t=1')).toBe(
      `${TEMPLATE_SOURCE_URL}/orbital/index.html?t=1`,
    )
  })

  it('ignores unknown styles and other paths', () => {
    expect(rewriteTemplateUrl('/templates/unknown.html')).toBeNull()
    expect(rewriteTemplateUrl('/templates/orbital.js')).toBeNull()
    expect(rewriteTemplateUrl('/api/templates/orbital.html')).toBeNull()
  })
})

describe('templateOutputName', () => {
  it('maps a built style page to dist/<style>.html', () => {
    expect(templateOutputName('orbital/index.html')).toBe('orbital.html')
  })

  it('ignores other output files', () => {
    expect(templateOutputName('index.html')).toBeNull()
    expect(templateOutputName('assets/index.js')).toBeNull()
  })
})
