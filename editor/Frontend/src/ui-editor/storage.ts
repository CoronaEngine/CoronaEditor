import { request } from '../corona'
import type {
  UiDocument,
  UiLoadResult,
  UiRenderResult,
  UiSaveResult,
} from './types'

export function loadUi(): Promise<UiLoadResult> {
  return request<UiLoadResult>('ui.load', {})
}

export function renderUi(document: UiDocument, preview = false): Promise<UiRenderResult> {
  return request<UiRenderResult>('ui.render', { document, preview })
}

export function saveUi(
  document: UiDocument,
  overwritePage = false,
): Promise<UiSaveResult> {
  const payload: Record<string, unknown> = { document }
  if (overwritePage) payload.overwrite_page = true
  return request<UiSaveResult>('ui.save', payload)
}
