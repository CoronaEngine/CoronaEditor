import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'

vi.mock('../corona', () => ({ request: vi.fn() }))

import { request } from '../corona'
import { loadUi, renderUi, saveUi } from './storage'
import { createDefaultDocument } from './document'

const requestMock = request as unknown as Mock

describe('UI editor storage requests', () => {
  beforeEach(() => {
    requestMock.mockReset()
    requestMock.mockResolvedValue({})
  })

  it('loads through ui.load', async () => {
    await loadUi()
    expect(requestMock).toHaveBeenCalledWith('ui.load', {})
  })

  it('renders with the preview flag', async () => {
    const document = createDefaultDocument()
    await renderUi(document, true)
    expect(requestMock).toHaveBeenCalledWith('ui.render', { document, preview: true })
  })

  it('saves the document without an overwrite flag first', async () => {
    const document = createDefaultDocument()
    await saveUi(document)
    expect(requestMock).toHaveBeenCalledWith('ui.save', { document })
  })

  it('adds overwrite_page when the caller confirms the overwrite', async () => {
    const document = createDefaultDocument()
    await saveUi(document, true)
    expect(requestMock).toHaveBeenCalledWith('ui.save', {
      document,
      overwrite_page: true,
    })
  })
})
