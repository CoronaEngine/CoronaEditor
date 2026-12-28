export const UI_FORMAT = 'corona.ui/1' as const

export const UI_VISIBLE_WHEN = ['always', 'playing', 'menu', 'finished', 'won', 'lost'] as const
export type UiVisibleWhen = (typeof UI_VISIBLE_WHEN)[number]

export const UI_ACTIONS = ['none', 'menu.close', 'save', 'load', 'restart', 'quit'] as const
export type UiAction = (typeof UI_ACTIONS)[number]

export type UiWidgetType = 'box' | 'text' | 'image' | 'button'
export type UiFontWeight = 400 | 600 | 700
export type UiTextAlign = 'left' | 'center' | 'right'
export type UiImageFit = 'contain' | 'cover' | 'fill'

export interface UiRect {
  x: number
  y: number
  w: number
  h: number
}

export interface UiResolution {
  width: number
  height: number
}

export interface UiBoxStyle {
  background: string
  borderColor: string
  borderWidth: number
  borderRadius: number
  opacity: number
}

export interface UiTextStyle {
  color: string
  fontSize: number
  fontWeight: UiFontWeight
  textAlign: UiTextAlign
}

export interface UiImageStyle {
  fit: UiImageFit
  opacity: number
}

export interface UiButtonStyle {
  background: string
  color: string
  fontSize: number
  fontWeight: UiFontWeight
  borderRadius: number
}

export interface UiWidgetBase<TType extends UiWidgetType, TStyle> {
  id: string
  type: TType
  name: string
  rect: UiRect
  style: TStyle
}

export type UiBoxWidget = UiWidgetBase<'box', UiBoxStyle>
export interface UiImageWidget extends UiWidgetBase<'image', UiImageStyle> {
  src: string
}
export interface UiTextWidget extends UiWidgetBase<'text', UiTextStyle> {
  text: string
  bindSlot?: string
}
export interface UiButtonWidget extends UiWidgetBase<'button', UiButtonStyle> {
  text: string
  action: UiAction
}

export type UiWidget = UiBoxWidget | UiTextWidget | UiImageWidget | UiButtonWidget

export interface UiScreen {
  id: string
  name: string
  visibleWhen: UiVisibleWhen
  widgets: UiWidget[]
}

export interface UiDocument {
  format: typeof UI_FORMAT
  resolution: UiResolution
  screens: UiScreen[]
}

export interface UiLoadResult {
  session?: string
  revision?: string
  document: UiDocument | null
  exists: boolean
  unmanaged: boolean
  page_stale: boolean
  project_url: string
}

export interface UiRenderResult {
  html: string
}

export type UiOverwriteReason = 'unmanaged_page' | 'page_modified'

export interface UiSaveResult {
  revision?: string
  document?: UiDocument | null
  saved: boolean
  sha256?: string
  requires_overwrite?: boolean
  reason?: UiOverwriteReason | 'document_modified'
}
