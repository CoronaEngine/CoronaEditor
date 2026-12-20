import { createApp, nextTick, type App } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'

const { instances } = vi.hoisted(() => ({ instances: [] as FakeMoveable[] }))

interface FakeMoveable {
  options: Record<string, any>
  handlers: Record<string, (event: any) => void>
  destroyed: boolean
}

vi.mock('moveable', () => {
  class FakeMoveable {
    options: Record<string, any>
    handlers: Record<string, (event: any) => void> = {}
    destroyed = false

    constructor(_container: HTMLElement, options: Record<string, any>) {
      this.options = options
      instances.push(this as unknown as FakeMoveable)
    }

    on(event: string, handler: (event: any) => void) {
      this.handlers[event] = handler
      return this
    }

    updateRect() {}

    destroy() {
      this.destroyed = true
    }
  }
  return { default: FakeMoveable }
})

import UiCanvas from './UiCanvas.vue'
import { createDefaultDocument, createWidget } from '../ui-editor/document'

const mounted: App[] = []

async function flush(): Promise<void> {
  for (let index = 0; index < 3; index += 1) {
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

function makeScreen() {
  const uiDocument = createDefaultDocument()
  const screen = uiDocument.screens[0]
  const first = createWidget('box')
  first.id = 'w-one'
  first.rect = { x: 10, y: 20, w: 100, h: 50 }
  const second = createWidget('text')
  second.id = 'w-two'
  second.rect = { x: 200, y: 100, w: 300, h: 40 }
  second.text = 'Hello'
  screen.widgets.push(first, second)
  return { uiDocument, screen }
}

function mountCanvas(options: { selectedId?: string | null; scale?: number } = {}) {
  const { uiDocument, screen } = makeScreen()
  const host = globalThis.document.createElement('div')
  globalThis.document.body.appendChild(host)
  const select = vi.fn()
  const rectCommit = vi.fn()
  const app = createApp(UiCanvas, {
    document: uiDocument,
    screen,
    selectedId: options.selectedId ?? null,
    projectUrl: 'file:///D:/project/',
    scale: options.scale ?? 1,
    onSelect: select,
    onRectCommit: rectCommit,
  })
  app.mount(host)
  mounted.push(app)
  return { app, host, uiDocument, screen, select, rectCommit }
}

afterEach(() => {
  for (const app of mounted.splice(0)) app.unmount()
  globalThis.document.body.innerHTML = ''
  instances.length = 0
})

describe('UiCanvas', () => {
  it('renders widgets at scaled inline positions', async () => {
    const { host } = mountCanvas()
    await flush()
    const first = host.querySelector('[data-widget-id="w-one"]') as HTMLElement
    expect(first).not.toBeNull()
    expect(first.style.left).toBe('10px')
    expect(first.style.top).toBe('20px')
    expect(first.style.width).toBe('100px')
    expect(first.style.height).toBe('50px')
    const second = host.querySelector('[data-widget-id="w-two"]') as HTMLElement
    expect(second.textContent).toContain('Hello')
  })

  it('creates a Moveable for the selected widget with grid and bounds', async () => {
    const { host } = mountCanvas({ selectedId: 'w-one' })
    await flush()
    const moveable = instances.at(-1)
    expect(moveable).toBeDefined()
    expect(moveable?.options.target).toBe(host.querySelector('[data-widget-id="w-one"]'))
    expect(moveable?.options.draggable).toBe(true)
    expect(moveable?.options.resizable).toBe(true)
    expect(moveable?.options.snappable).toBe(true)
    expect(moveable?.options.snapGridWidth).toBe(8)
    expect(moveable?.options.snapGridHeight).toBe(8)
    expect(moveable?.options.bounds).toEqual({
      left: 0, top: 0, right: 1920, bottom: 1080,
    })
  })

  it('commits the last drag and resize values in logical coordinates', async () => {
    const { rectCommit } = mountCanvas({ selectedId: 'w-one' })
    await flush()
    const moveable = instances.at(-1)!
    moveable.handlers.drag?.({ left: 120, top: 60 })
    moveable.handlers.dragEnd?.({})
    expect(rectCommit).toHaveBeenLastCalledWith({
      id: 'w-one', rect: { x: 120, y: 60, w: 100, h: 50 },
    })

    moveable.handlers.resize?.({ width: 200, height: 80, drag: { left: 40, top: 30 } })
    moveable.handlers.resizeEnd?.({})
    expect(rectCommit).toHaveBeenLastCalledWith({
      id: 'w-one', rect: { x: 40, y: 30, w: 200, h: 80 },
    })
  })

  it('converts screen coordinates back through the canvas scale', async () => {
    const { rectCommit } = mountCanvas({ selectedId: 'w-one', scale: 0.5 })
    await flush()
    const moveable = instances.at(-1)!
    expect(moveable.options.snapGridWidth).toBe(4)
    moveable.handlers.drag?.({ left: 60, top: 30 })
    moveable.handlers.dragEnd?.({})
    expect(rectCommit).toHaveBeenLastCalledWith({
      id: 'w-one', rect: { x: 120, y: 60, w: 100, h: 50 },
    })

    moveable.handlers.resize?.({ width: 100, height: 40, drag: { left: 20, top: 10 } })
    moveable.handlers.resizeEnd?.({})
    expect(rectCommit).toHaveBeenLastCalledWith({
      id: 'w-one', rect: { x: 40, y: 20, w: 200, h: 80 },
    })
  })

  it('suppresses the click that follows a drag or resize gesture', async () => {
    const { host, select } = mountCanvas({ selectedId: 'w-one' })
    await flush()
    const moveable = instances.at(-1)!
    expect(typeof moveable.handlers.dragStart).toBe('function')
    moveable.handlers.dragStart?.({})
    moveable.handlers.drag?.({ left: 120, top: 60 })
    moveable.handlers.dragEnd?.({})
    await flush()
    ;(host.querySelector('.ui-editor-canvas') as HTMLElement).click()
    expect(select).not.toHaveBeenCalled()

    expect(typeof moveable.handlers.resizeStart).toBe('function')
    moveable.handlers.resizeStart?.({})
    moveable.handlers.resize?.({ width: 200, height: 80, drag: { left: 40, top: 30 } })
    moveable.handlers.resizeEnd?.({})
    await flush()
    ;(host.querySelector('.ui-editor-canvas') as HTMLElement).click()
    expect(select).not.toHaveBeenCalled()
  })

  it('selects a clicked widget and clears on an empty click', async () => {
    const { host, select } = mountCanvas()
    await flush()
    ;(host.querySelector('[data-widget-id="w-one"]') as HTMLElement).click()
    expect(select).toHaveBeenLastCalledWith('w-one')
    ;(host.querySelector('.ui-editor-canvas') as HTMLElement).click()
    expect(select).toHaveBeenLastCalledWith(null)
  })

  it('destroys the Moveable on unmount', async () => {
    const { app } = mountCanvas({ selectedId: 'w-one' })
    await flush()
    const moveable = instances.at(-1)!
    app.unmount()
    expect(moveable.destroyed).toBe(true)
  })
})
