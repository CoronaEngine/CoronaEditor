import { request } from './editorRpc'

type Ref = { $ref: string; $type: string }
type Target = Ref | { scene: number; actor?: number }
type Params = Record<string, unknown>
type Call = (name: string, params: Params) => Promise<unknown>
type Signature = { parameters: { name: string; type: string; required: boolean }[]; returnType: string }

export interface ReflectionSchema {
  structures: Record<string, Record<string, string>>
  enums: Record<string, string[]>
  functions: Record<string, Signature>
  types: Record<string, {
    methods: Record<string, Signature>
    properties: Record<string, { type: string; writable: boolean }>
  }>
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

export class ReflectionClient {
  constructor(private readonly send: Call = request) {}

  private decode = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(this.decode)
    if (value && typeof value === 'object') {
      const row = value as Params
      if (typeof row.$int === 'string') return BigInt(row.$int)
      if (typeof row.$ref === 'string' && typeof row.$type === 'string')
        return new RemoteObject(this, row as Ref)
      return mapRecord(row, this.decode)
    }
    return value
  }

  async call<T>(op: string, params: Params): Promise<T> {
    return this.decode(await this.send('reflection.' + op, encode(params) as Params)) as T
  }

  describe() { return this.call<ReflectionSchema>('describe', {}) }

  invoke<T>(name: string, args: unknown[] = [], fields?: string[]) {
    return this.call<T>('invoke', { name, args, fields })
  }

  scene(scene: number) { return new RemoteObject(this, { scene }) }
  actor(scene: number, actor: number) { return new RemoteObject(this, { scene, actor }) }
}

export class RemoteObject {
  private released = false

  constructor(private readonly client: ReflectionClient, private readonly target: Target) {}

  get type() {
    if ('$type' in this.target) return this.target.$type
    return 'actor' in this.target ? 'Actor' : 'Scene'
  }

  private async call<T>(op: string, params: Params) {
    if (this.released) throw new Error('Object reference released')
    return this.client.call<T>(op, params)
  }

  get<T>(name: string, fields?: string[]) {
    return this.call<T>('get', { target: this.target, name, fields })
  }

  set(name: string, value: unknown) {
    return this.call<void>('set', { target: this.target, name, value })
  }

  invoke<T>(name: string, args: unknown[] = [], fields?: string[], kwargs?: Params) {
    return this.call<T>('invoke', { target: this.target, name, args, kwargs, fields })
  }

  async read<T = Params>(names: string[]): Promise<T> {
    const calls = names.map(name => ({ op: 'get', target: this.target, name }))
    const values = await this.call<unknown[]>('batch', { calls })
    return Object.fromEntries(names.map((name, i) => [name, values[i]])) as T
  }

  async update(values: Params): Promise<void> {
    const calls = Object.entries(values).map(([name, value]) => ({
      op: 'set', target: this.target, name, value,
    }))
    await this.call('batch', { calls })
  }

  async release() {
    if (this.released) return
    if ('$ref' in this.target) await this.call('release', { target: this.target })
    this.released = true
  }
}

export const reflection = new ReflectionClient()
