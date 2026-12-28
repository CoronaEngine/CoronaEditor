import { createApp, h, ref } from 'vue'
import { expect, it, vi } from 'vitest'
import schema from '../dev/reflection.fixture.json'
import PropertiesPanel from './PropertiesPanel.vue'
import { reflection, ReflectionClient } from '../reflection'

it('uses reflected enum choices and write permissions and drops a stale selection', async () => {
  const snapshot = structuredClone(schema)
  snapshot.enums.BodyType = ['static', 'custom']
  snapshot.types.Actor.properties.name.writable = false
  snapshot.types.Actor.properties.transform.writable = false
  let first!: (value: unknown) => void
  const slow = new Promise(resolve => { first = resolve })
  const transform = { position: [1, 2, 3], rotation: {}, scale: [1, 1, 1] }
  const request = vi.fn((method: string, params: { calls: { target: { actor: number } }[] }) => {
    if (method === 'describe') return snapshot
    if (method === 'batch') return params.calls[0].target.actor === 1 ? slow : ['Player', true, transform]
    if (method === 'get') return { body: 'static' }
    if (method === 'set') return null
    throw Error(method)
  })
  vi.stubGlobal('coronaNative', { __reflection: request })
  const actor = ref(1)
  const root = document.createElement('div')
  const app = createApp(() => h(PropertiesPanel, { scene: 2, actor: actor.value }))
  try {
    app.mount(root)
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2))
    actor.value = 3
    await vi.waitFor(() => expect(root.querySelector('select')?.value).toBe('static'))
    first(['Stale', false, transform])
    await Promise.resolve()
    expect(root.querySelector<HTMLInputElement>('input')?.readOnly).toBe(true)
    expect(root.querySelector('fieldset')?.disabled).toBe(true)
    const select = root.querySelector('select')!
    expect(Array.from(select.options, option => option.value)).toEqual(['static', 'custom'])
    select.value = 'custom'
    select.dispatchEvent(new Event('change'))
    await vi.waitFor(() => expect(request).toHaveBeenCalledWith('set', expect.objectContaining({
      name: 'mechanics', target: { scene: 2, actor: 3 }, value: expect.objectContaining({ body: 'custom' }),
    })))
    expect(root.textContent).toContain('Player')
    expect(request.mock.calls.filter(([op]) => op === 'describe')).toHaveLength(1)
  } finally {
    app.unmount()
    vi.unstubAllGlobals()
  }
})

function inspector(hasBody = true) {
  const snapshot = structuredClone(schema)
  Object.assign(snapshot.structures.MechanicsState, {
    spring: 'optional<Spring>', tags: 'list<string>', limit: 'uint64',
  })
  Object.assign(snapshot.structures, { Spring: { stiffness: 'double', enabled: 'bool' } })
  Object.assign(snapshot.types.Actor.properties, {
    title: { type: 'string', writable: true },
  })
  const state: Record<string, unknown> = {
    name: 'Box', has_body: hasBody, visible: true, title: 'Custom',
    transform: { position: [1, 2, 3], rotation: { pitch: 0, yaw: Math.PI / 2, roll: 0 }, scale: [1, 1, 1] },
    mechanics: { body: 'dynamic', mass: 5, lock_linear: [false, false, true],
      spring: { stiffness: 4, enabled: true }, tags: ['a', 'b'], limit: 1 },
  }
  const send = vi.fn(async (op: string, params: Record<string, unknown>) => {
    if (op === 'describe') return snapshot
    if (op === 'batch') return (params.calls as { name: string }[]).map(({ name }) => state[name])
    if (op === 'get') return state[String(params.name)]
    if (op === 'set') { state[String(params.name)] = params.value; return null }
    throw Error(op)
  })
  const client = new ReflectionClient(send)
  const spy = vi.spyOn(reflection, 'bind').mockImplementation(() => client.bind())
  const root = document.createElement('div')
  const app = createApp(PropertiesPanel, { scene: 1, actor: 2 })
  app.mount(root)
  function input(path: string) {
    const field = root.querySelector<HTMLInputElement>('[data-path="' + path + '"]')
    if (!field) throw Error('Missing control ' + path)
    return field
  }
  function change(path: string, value: string | boolean) {
    const field = input(path)
    if (typeof value === 'boolean') field.checked = value
    else field.value = value
    field.dispatchEvent(new Event('change'))
  }
  return { root, send, state, input, change, close: () => { app.unmount(); spy.mockRestore() } }
}

it('accepts native float32 round trips but detects a one-step external change', async () => {
  const view = inspector()
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  try {
    await vi.waitFor(() => expect(view.root.textContent).toContain('Box'))
    const x = 'transform.position.0'
    view.change(x, '1.1')
    await vi.waitFor(() => expect(view.state.transform).toMatchObject({ position: [1.1, 2, 3] }))
    const nativeX = (value: number) => {
      view.state.transform = { ...view.state.transform as object, position: [Math.fround(value), 2, 3] }
    }
    nativeX(1.1)
    view.change(x, '1.2')
    await vi.waitFor(() => expect(view.state.transform).toMatchObject({ position: [1.2, 2, 3] }))
    expect(confirm).not.toHaveBeenCalled()
    nativeX(Math.fround(1.2) + 2 ** -23)
    view.change(x, '1.3')
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledOnce())
  } finally { confirm.mockRestore(); view.close() }
})

it('discovers new fields and preserves siblings across rapid nested edits', async () => {
  const view = inspector()
  try {
    await vi.waitFor(() => expect(view.root.textContent).toContain('Box'))
    expect(view.input('title').value).toBe('Custom')
    expect(Number(view.input('transform.rotation.yaw').value)).toBeCloseTo(90)
    view.change('transform.rotation.yaw', '45')
    view.change('transform.position.1', '7')
    view.change('mechanics.spring.stiffness', '8.5')
    view.change('mechanics.lock_linear.0', true)
    view.change('mechanics.tags.1', 'updated')
    view.change('mechanics.limit', '18446744073709551615')
    await vi.waitFor(() => expect(view.state.mechanics).toMatchObject({
      spring: { stiffness: 8.5, enabled: true }, mass: 5, lock_linear: [true, false, true],
      tags: ['a', 'updated'], limit: { $int: '18446744073709551615' },
    }))
    expect(view.state.transform).toMatchObject({
      position: [1, 7, 3], rotation: { yaw: Math.PI / 4 }, scale: [1, 1, 1],
    })
  } finally { view.close() }
})

it('skips unavailable physics and rejects empty names and empty numbers', async () => {
  const view = inspector(false)
  try {
    await vi.waitFor(() => expect(view.root.textContent).toContain('Box'))
    expect(view.root.textContent).toContain('没有物理刚体')
    view.change('name', '   ')
    view.change('transform.position.0', '')
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(view.send.mock.calls.map(([op]) => op)).toEqual(['describe', 'batch'])
    expect(view.input('name').value).toBe('Box')
    expect(view.input('transform.position.0').value).toBe('1')
  } finally { view.close() }
})

it('preserves an externally edited sibling and lets the user reject a same-field overwrite', async () => {
  const view = inspector()
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  try {
    await vi.waitFor(() => expect(view.root.textContent).toContain('Box'))
    view.state.transform = { ...(view.state.transform as object), position: [1, 55, 3] }
    view.change('transform.position.0', '9')
    await vi.waitFor(() => expect(view.state.transform).toMatchObject({ position: [9, 55, 3] }))
    expect(confirm).not.toHaveBeenCalled()
    view.state.transform = { ...(view.state.transform as object), position: [42, 55, 3] }
    view.change('transform.position.0', '7')
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledOnce())
    expect(view.state.transform).toMatchObject({ position: [42, 55, 3] })
    expect(view.input('transform.position.0').value).toBe('42')
  } finally {
    confirm.mockRestore()
    view.close()
  }
})

it('refuses to overwrite another update that arrives while confirming', async () => {
  const view = inspector()
  try {
    await vi.waitFor(() => expect(view.root.textContent).toContain('Box'))
    view.state.name = 'First'
    vi.spyOn(window, 'confirm').mockImplementation(() => {
      view.state.name = 'Second'
      return true
    })
    view.change('name', 'Local')
    await vi.waitFor(() => expect(view.root.textContent).toContain('再次变化'))
    expect(view.state.name).toBe('Second')
    expect(view.input('name').value).toBe('Second')
  } finally {
    view.close()
    vi.restoreAllMocks()
  }
})
