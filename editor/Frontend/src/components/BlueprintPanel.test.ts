import { createApp, nextTick, type App } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'

vi.mock('../corona', () => ({
  corona: { listActors: vi.fn(() => []), listCameras: vi.fn(() => []) },
  on: vi.fn(() => () => {}),
  request: vi.fn(),
}))

vi.mock('./NodeCanvas.vue', () => ({
  default: {
    name: 'NodeCanvas',
    props: ['graph', 'issues'],
    emits: ['change'],
    setup(
      _props: { graph: unknown },
      {
        emit,
        expose,
      }: {
        emit: (name: string, payload: unknown) => void
        expose: (api: Record<string, unknown>) => void
      },
    ) {
      ;(globalThis as unknown as { __canvasEmit?: (graph: unknown) => void }).__canvasEmit = (
        graph,
      ) => emit('change', graph)
      expose({
        serialize: () => _props.graph,
        captureCenter: () => {},
        restoreCenter: async () => {},
        focusNode: () => {},
        addNodeAtCenter: () => {},
        resetView: () => {},
      })
      return () => null
    },
  },
}))

import { onEdit } from '../core/operations'
import BlueprintPanel from './BlueprintPanel.vue'
import { request } from '../corona'

const requestMock = request as unknown as Mock

const DOC_A = { id: 'bp-a-123456', name: 'A', scene: 1, updated_at: 1, variables: [], graph: { version: 1, nodes: [], edges: [] } }
const DOC_B = { id: 'bp-b-123456', name: 'B', scene: 1, updated_at: 2, variables: [], graph: { version: 1, nodes: [], edges: [] } }

async function flush(): Promise<void> {
  for (let index = 0; index < 5; index += 1) {
    await Promise.resolve()
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

function button(host: HTMLElement, label: string): HTMLButtonElement {
  const found = Array.from(host.querySelectorAll('button')).find(
    (candidate) => candidate.textContent?.trim() === label,
  )
  if (!found) throw new Error(`button ${label} not found`)
  return found
}

function click(element: Element): void {
  element.dispatchEvent(new MouseEvent('click', { bubbles: true }))
}

function hostRequest(overrides: Record<string, (payload: unknown) => unknown> = {}) {
  return async (name: string, payload?: unknown) => {
    if (overrides[name]) return overrides[name](payload)
    if (name === 'blueprint.catalog') return __BLUEPRINT_CATALOG__
    if (name === 'project.current') return { scene: 1 }
    if (name === 'blueprint.list') return { scene_id: 's1', documents: [DOC_A, DOC_B] }
    if (name === 'blueprint.get') {
      const id = (payload as { id?: string }).id
      return id === DOC_B.id ? DOC_B : DOC_A
    }
    if (name === 'blueprint.save') return { id: (payload as { id: string }).id, updated_at: 9 }
    if (name === 'blueprint.render') {
      return { source: 'HANDLERS = {}\n', line_map: [], diagnostics: [], ok: true, handler_count: 0 }
    }
    throw new Error(`unexpected request ${name}`)
  }
}

let app: App | null = null
let host: HTMLElement

async function mountPanel(): Promise<void> {
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp(BlueprintPanel, { scene: 1 })
  app.mount(host)
  await flush()
}

beforeEach(() => {
  ;(globalThis as unknown as { coronaNative?: unknown }).coronaNative = {
    __rpcEndpoint: () => '',
  }
  requestMock.mockReset()
  requestMock.mockImplementation(hostRequest())
})

afterEach(() => {
  app?.unmount()
  app = null
  host?.remove()
  delete (globalThis as unknown as { coronaNative?: unknown }).coronaNative
  delete (globalThis as unknown as { __canvasEmit?: unknown }).__canvasEmit
})

describe('BlueprintPanel', () => {
  it('blocks document reads on catalog failure and retries before opening a graph', async () => {
    requestMock.mockImplementationOnce(async () => { throw new Error('catalog offline') })
    await mountPanel()
    expect(requestMock.mock.calls.map(([name]) => name)).toEqual(['blueprint.catalog'])
    expect((host.querySelector('[data-action="new-blueprint"]') as HTMLButtonElement).disabled).toBe(true)
    click(button(host, '重试加载节点库'))
    await flush()
    expect(requestMock).toHaveBeenCalledWith('blueprint.get', { scene: 1, id: DOC_A.id })
    expect(host.textContent).toContain('读取 Actor.visible')
  })

  it('loads the project documents and the first one', async () => {
    await mountPanel()
    expect((host.querySelector('.bp__name') as HTMLInputElement).value).toBe('A')
    expect(requestMock).toHaveBeenCalledWith('blueprint.get', { scene: 1, id: DOC_A.id })
  })

  it('keeps the document dirty when a save fails and refuses to switch away', async () => {
    requestMock.mockImplementation(
      hostRequest({
        'blueprint.save': () => {
          throw Object.assign(new Error('disk full'), { code: 'SAVE_FAILED' })
        },
      }),
    )
    await mountPanel()

    ;(globalThis as unknown as { __canvasEmit: (graph: unknown) => void }).__canvasEmit({
      version: 1,
      nodes: [{ id: 'n1', type: 'on_start', position: { x: 0, y: 0 }, fields: {} }],
      edges: [],
    })
    await flush()

    click(button(host, '保存'))
    await flush()

    expect(host.querySelector('.banner')?.textContent).toContain('disk full')
    expect(host.textContent).toContain('未保存')

    // 保存失败时切文档必须被拦住，否则这次编辑就丢了。
    click(host.querySelectorAll('.row')[1])
    await flush()

    expect((host.querySelector('.bp__name') as HTMLInputElement).value).toBe('A')
    expect(requestMock).not.toHaveBeenCalledWith('blueprint.get', { scene: 1, id: DOC_B.id })
  })

  it('regenerates a missing module', async () => {
    requestMock.mockImplementation(
      hostRequest({
        'blueprint.get': () => ({ ...DOC_A, source: '', source_stale: true }),
      }),
    )
    await mountPanel()

    expect(requestMock).toHaveBeenCalledWith(
      'blueprint.save',
      expect.objectContaining({ scene: 1, id: DOC_A.id }),
    )
  })

  it('previews through the render signal', async () => {
    await mountPanel()

    click(button(host, '编译预览'))
    await flush()

    expect(requestMock).toHaveBeenCalledWith(
      'blueprint.render',
      expect.objectContaining({ scene: 1, id: DOC_A.id, name: 'A' }),
    )
    expect(host.querySelector('.bp-code')?.textContent).toContain('HANDLERS')
  })

  it('creates a new blueprint with a starter event node', async () => {
    await mountPanel()

    const plus = host.querySelector('button[title="新建蓝图"]')
    expect(plus).not.toBeNull()
    click(plus as Element)
    await flush()

    const saveCall = requestMock.mock.calls.find(([name]) => name === 'blueprint.save')
    expect(saveCall).toBeTruthy()
    const payload = saveCall?.[1] as { graph: { nodes: { type: string }[] } }
    expect(payload.graph.nodes.map((node) => node.type)).toContain('on_start')
  })

  it('clears the canvas without saving an empty graph', async () => {
    await mountPanel()
    expect(requestMock.mock.calls.some(([name]) => name === 'blueprint.save')).toBe(false)

    click(button(host, '清空'))
    await flush()

    expect(requestMock.mock.calls.some(([name]) => name === 'blueprint.save')).toBe(false)
  })

  it('drops the cleared canvas when switching documents', async () => {
    await mountPanel()

    click(button(host, '清空'))
    await flush()

    click(host.querySelectorAll('.row')[1])
    await flush()

    expect(requestMock.mock.calls.some(([name]) => name === 'blueprint.save')).toBe(false)
    expect((host.querySelector('.bp__name') as HTMLInputElement).value).toBe('B')
  })

  it('does not save a cleared canvas through the explicit save hook', async () => {
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp(BlueprintPanel, { scene: 1 })
    const panel = app.mount(host) as unknown as { saveNow: () => Promise<boolean> }
    await flush()

    click(button(host, '清空'))
    await flush()

    await panel.saveNow()
    await flush()

    expect(requestMock.mock.calls.some(([name]) => name === 'blueprint.save')).toBe(false)
  })
})

it('records an unsaved blueprint rename once and skips loading the document', async () => {
  const seen = vi.fn()
  const stop = onEdit(seen)
  try {
    await mountPanel()
    expect(seen).not.toHaveBeenCalled()
    const name = host.querySelector<HTMLInputElement>('.bp__name')!
    name.value = 'Changed'
    name.dispatchEvent(new Event('input'))
    name.dispatchEvent(new Event('change'))
    name.dispatchEvent(new Event('change'))
    expect(seen).toHaveBeenCalledTimes(1)
    expect(seen).toHaveBeenCalledWith(expect.objectContaining({
      domain: 'blueprint', action: 'draft.edit', before: 'A', after: 'Changed',
    }))
  } finally { stop() }
})

it('protects externally edited generated code until reviewed', async () => {
  requestMock.mockImplementation(hostRequest({
    'blueprint.get': () => ({ ...DOC_A, source: 'user = 1', source_stale: true, revision: 'r1' }),
  }))
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  try {
    await mountPanel()
    click(button(host, '核对外部修改'))
    await flush()
    expect(confirm).toHaveBeenCalledOnce()
    expect(requestMock.mock.calls.some(([name]) => name === 'blueprint.save')).toBe(false)
  } finally { confirm.mockRestore() }
})

it('merges an external variable change with a local rename and saves against the reviewed revision', async () => {
  let reads = 0
  const variable = { name: 'speed', type: 'number', value: 12 }
  requestMock.mockImplementation(hostRequest({
    'blueprint.get': () => ++reads === 1 ? { ...DOC_A, revision: 'r1' }
      : { ...DOC_A, revision: 'r2', variables: [variable] },
    'blueprint.save': payload => {
      if ((payload as { revision: string }).revision === 'r1') {
        throw Object.assign(new Error('changed'), { code: 'CONFLICT' })
      }
      return { id: DOC_A.id, updated_at: 3, revision: 'r3' }
    },
  }))
  await mountPanel()
  const name = host.querySelector<HTMLInputElement>('.bp__name')!
  name.value = 'Local'
  name.dispatchEvent(new Event('input'))
  name.dispatchEvent(new Event('change'))
  await nextTick()
  click(button(host, '保存'))
  await flush()
  click(button(host, '核对外部修改'))
  await flush()
  expect(requestMock.mock.calls.filter(([method]) => method === 'blueprint.save')).toHaveLength(1)
  click(button(host, '保存'))
  await flush()
  expect(requestMock).toHaveBeenCalledWith('blueprint.save', expect.objectContaining({
    revision: 'r2', name: 'Local', variables: [variable],
  }))
})
