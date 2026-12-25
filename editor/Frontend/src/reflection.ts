function native() {
  return (globalThis as { coronaNative?: { __reflection?: Call } }).coronaNative?.__reflection
}

async function dispatch(op: string, params: Params) {
  const call = native()
  if (!call) throw Error('Native reflection unavailable')
  return call(op, params)
}

type Ref = { $ref: string; $type: string }
type Target = Ref | { scene: number; actor?: number; camera?: number; model?: number }
type Params = Record<string, unknown>
type Call = (name: string, params: Params) => Promise<unknown>
type Signature = { parameters: { name: string; type: string; required: boolean }[]; returnType: string }
type Property = { type: string; writable: boolean }
type Invocation = { args?: unknown[]; kwargs?: Params; fields?: string[] }
type Method = <T = void>(options?: Invocation) => Promise<T>
type Accessor = Property & {
  get<T = unknown>(fields?: string[]): Promise<T>
  set(value: unknown): Promise<void>
}

export interface ReflectionSchema {
  structures: Record<string, Record<string, string>>
  enums: Record<string, string[]>
  functions: Record<string, Signature>
  types: Record<string, { methods: Record<string, Signature>; properties: Record<string, Property> }>
}

function member<T>(table: Record<string, T>, name: string): T {
  if (!table || !Object.hasOwn(table, name)) throw Error('Unknown reflected member ' + name)
  return table[name]
}

function mapRecord(value: Params, convert: (item: unknown) => unknown) {
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, convert(v)]))
}

function encode(value: unknown): unknown {
  if (typeof value === 'bigint') return { $int: String(value) }
  if (Array.isArray(value)) return value.map(encode)
  if (value && typeof value === 'object') return mapRecord(value as Params, encode)
  return value
}

// Descriptors and structure edits are partial. Missing fields retain SDK defaults or current values.
function validate(schema: ReflectionSchema, type: string, value: unknown, path: string): void {
  const invalid = () => { throw TypeError(path + ' expects ' + type) }
  if (type.startsWith('optional<')) {
    if (value != null) validate(schema, type.slice(9, -1), value, path)
  } else if (type.startsWith('list<')) {
    if (!Array.isArray(value)) return invalid()
    value.forEach((item, i) => validate(schema, type.slice(5, -1), item, path + '[' + i + ']'))
  } else if (type === 'Vec3' || type === 'Color') {
    const length = type === 'Vec3' ? 3 : 4
    if (!Array.isArray(value) || value.length !== length || !value.every(Number.isFinite)) invalid()
  } else if (Object.hasOwn(schema.enums, type)) {
    if (typeof value !== 'string' || !schema.enums[type].includes(value)) invalid()
  } else if (Object.hasOwn(schema.structures, type)) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid()
    for (const [key, field] of Object.entries(value)) {
      if (field !== undefined) validate(schema, member(schema.structures[type], key), field, path + '.' + key)
    }
  } else if (/^u?int(8|16|32|64)$/.test(type)) {
    if (typeof value !== 'bigint' && (typeof value !== 'number' || !Number.isSafeInteger(value))) return invalid()
    const bits = Number(type.split('int')[1])
    const normalized = type.startsWith('u') ? BigInt.asUintN(bits, BigInt(value)) : BigInt.asIntN(bits, BigInt(value))
    if (normalized !== BigInt(value)) invalid()
  } else if (type === 'string' && typeof value !== 'string'
          || type === 'bool' && typeof value !== 'boolean'
          || (type === 'float' || type === 'double') && !Number.isFinite(value)) invalid()
}

function projection(schema: ReflectionSchema, type: string, fields?: string[]) {
  if (!fields) return
  while (type.startsWith('list<') || type.startsWith('optional<')) type = type.slice(type.indexOf('<') + 1, -1)
  const properties = member(schema.types, type).properties
  for (const field of fields) member(properties, field)
}

export class ReflectionClient {
  private cached?: { version: unknown; binding: Promise<Bindings> }

  constructor(private readonly send: Call = dispatch, private readonly version: () => unknown = native) {}

  bind(): Promise<Bindings> {
    const version = this.version()
    if (this.cached && this.cached.version === version) return this.cached.binding
    const current = () => {
      if (version !== this.version()) throw Error('Reflection session changed')
    }
    const binding = this.send('describe', {}).then(schema => {
      current()
      return new Bindings(schema as ReflectionSchema, async (method, params) => {
        current()
        const result = await this.send(method, encode(params) as Params)
        current()
        return result
      })
    }).catch(error => {
      if (this.cached?.binding === binding) this.cached = undefined
      throw error
    })
    this.cached = { version, binding }
    return binding
  }
}

type Invoke = <T>(op: string, params: Params) => Promise<T>

function methods(schema: ReflectionSchema, signatures: Record<string, Signature>, call: Invoke) {
  const result: Record<string, Method> = Object.create(null)
  for (const [name, signature] of Object.entries(signatures)) {
    result[name] = async <T>({ args = [], kwargs = {}, fields }: Invocation = {}) => {
      const params = signature.parameters
      if (args.length > params.length) throw Error('Too many arguments for ' + name)
      for (const key of Object.keys(kwargs)) {
        const index = params.findIndex(p => p.name === key)
        if (index === -1) throw Error('Unknown argument ' + key)
        if (index < args.length) throw Error('Duplicate argument ' + key)
      }
      params.forEach((p, i) => {
        const value = i < args.length ? args[i] : Object.hasOwn(kwargs, p.name) ? kwargs[p.name] : undefined
        if (value === undefined) {
          if (i >= args.length && !p.required) return
          throw Error('Missing argument ' + name + '.' + p.name)
        }
        validate(schema, p.type, value, name + '.' + p.name)
      })
      projection(schema, signature.returnType, fields)
      return call<T>('invoke', { name, args, kwargs, fields })
    }
  }
  return result
}

class Bindings {
  readonly functions: Record<string, Method>

  constructor(readonly schema: ReflectionSchema, private readonly send: Call) {
    this.functions = methods(schema, schema.functions, this.call)
  }

  private decode = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(this.decode)
    if (value && typeof value === 'object') {
      const row = value as Params
      if (typeof row.$int === 'string') return BigInt(row.$int)
      if (typeof row.$ref === 'string' && typeof row.$type === 'string')
        return this.object(row.$type, row as Ref)
      return mapRecord(row, this.decode)
    }
    return value
  }

  private call = async <T>(op: string, params: Params): Promise<T> =>
    this.decode(await this.send(op, params)) as T

  private object(type: string, target: Target) {
    return new RemoteObject(this.schema, type, target, this.call)
  }

  scene(scene: number) { return this.object('Scene', { scene }) }
  camera(scene: number, camera: number) { return this.object('Camera', { scene, camera }) }
  model(scene: number, model: number) { return this.object('Model', { scene, model }) }
  actor(scene: number, actor: number) { return this.object('Actor', { scene, actor }) }
}

export class RemoteObject {
  private released = false
  readonly methods: Record<string, Method>
  readonly properties: Record<string, Accessor> = Object.create(null)

  constructor(private readonly schema: ReflectionSchema, readonly type: string,
              private readonly target: Target, private readonly send: Invoke) {
    const info = member(schema.types, type)
    this.methods = methods(schema, info.methods, this.call)
    for (const [name, prop] of Object.entries(info.properties)) {
      this.properties[name] = {
        ...prop,
        get: async <T>(fields?: string[]) => {
          projection(schema, prop.type, fields)
          return this.call<T>('get', { name, fields })
        },
        set: async value => {
          this.validateWrite(name, value)
          await this.call('set', { name, value })
        },
      }
    }
  }

  private call = async <T>(op: string, params: Params): Promise<T> => {
    if (this.released) throw Error('Object reference released')
    return this.send<T>(op, op === 'batch' ? params : { target: this.target, ...params })
  }

  private validateWrite(name: string, value: unknown) {
    const prop = member(this.properties, name)
    if (!prop.writable) throw Error(this.type + '.' + name + ' is read-only')
    validate(this.schema, prop.type, value, this.type + '.' + name)
  }

  async read<T = Params>(names: string[]): Promise<T> {
    const calls = names.map(name => {
      member(this.properties, name)
      return { op: 'get', target: this.target, name }
    })
    const values = await this.call<unknown[]>('batch', { calls })
    return Object.fromEntries(names.map((name, i) => [name, values[i]])) as T
  }

  async update(values: Params): Promise<void> {
    const calls = Object.entries(values).map(([name, value]) => {
      this.validateWrite(name, value)
      return { op: 'set', target: this.target, name, value }
    })
    await this.call('batch', { calls })
  }

  async release() {
    if (this.released) return
    if ('$ref' in this.target) await this.call('release', {})
    this.released = true
  }
}

export const reflection = new ReflectionClient()

// Share one revision read across panels. Schedule after completion so a stalled
// scene cannot fill the native queue or deliver stale events after unsubscribe.
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setTimeout> | undefined
let generation = 0

async function watchScene(token: number, last?: number | bigint) {
  try {
    const api = await reflection.bind()
    if (token !== generation) return
    const revision = await api.functions['scene.revision']<number | bigint>()
    if (token !== generation) return
    if (last !== undefined && revision !== last) {
      for (const notify of listeners) {
        try { notify() } catch (error) { console.error(error) }
      }
    }
    last = revision
  } catch (error) {
    if (token === generation) console.error(error)
  }
  if (token === generation) timer = setTimeout(() => watchScene(token, last), 100)
}

export function on(_event: 'scene.changed', listener: () => void) {
  if (!native()) return () => {}
  listeners.add(listener)
  if (listeners.size === 1) void watchScene(++generation)
  return () => {
    if (listeners.delete(listener) && !listeners.size) {
      generation++
      clearTimeout(timer)
    }
  }
}
