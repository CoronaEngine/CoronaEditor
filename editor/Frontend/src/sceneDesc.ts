import type { ActorDesc, BodyKind } from './corona'

/**
 * 引擎的刚体是「创建时 opt-in」：`ActorDesc.mechanics` 缺省时 Actor 不会挂物理身体，
 * 之后 `actor.set_mechanics` 会返回 NotFound，检查器里的物理参数就永远写不进去。
 * 编辑器创建的 Actor 一律显式要一个默认刚体，物理页才有东西可改。
 */
export interface BodyDesc {
  body: BodyKind
  mass: number
  restitution: number
  damping: number
  lock_linear: [boolean, boolean, boolean]
  lock_angular: [boolean, boolean, boolean]
}

export const DEFAULT_MECHANICS: BodyDesc = {
  body: 'dynamic',
  mass: 1,
  restitution: 0.8,
  damping: 0.99,
  lock_linear: [false, false, false],
  lock_angular: [false, false, false],
}

function copyBody(source: BodyDesc): BodyDesc {
  return {
    ...source,
    lock_linear: [...source.lock_linear],
    lock_angular: [...source.lock_angular],
  }
}

/** 给 Actor 描述补一个默认刚体；调用方显式给的刚体原样保留。 */
export function actorDescWithBody(desc: ActorDesc): ActorDesc {
  if (desc.mechanics) return desc
  return { ...desc, mechanics: copyBody(DEFAULT_MECHANICS) }
}
