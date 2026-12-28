import type { Edit, RecordedEdit } from '../core/operations'
import { course, lessons } from './lessons'

export interface Progress {
  owner: string
  completed: string[]
  save: (ids: string[]) => void
}

function validIds(value: unknown) {
  return lessons.filter(step => Array.isArray(value) && value.includes(step.id)).map(step => step.id)
}

export function progressFor(path: string, local: RecordedEdit, rows: RecordedEdit[],
  record: (edit: Edit) => void): Progress {
  const version = course.id + '@' + course.version
  const key = 'corona.edu.' + JSON.stringify([path, local.sceneId, local.userId || null, version])
  let profile: string | null = null
  if (!local.userId) {
    try {
      profile = localStorage.getItem(key + '.profile')
      if (!profile) {
        profile = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
        localStorage.setItem(key + '.profile', profile)
      }
    } catch {
      profile = local.clientId ?? null
    }
  }
  const owner = JSON.stringify([local.userId, profile])
  const completed = new Set<string>()
  try {
    for (const id of validIds(JSON.parse(localStorage.getItem(key) || '[]'))) completed.add(id)
  } catch { /* Storage disabled or stale cache. */ }
  for (const row of rows) {
    if (row.domain !== 'project' || row.action !== 'edu.progress' || row.source !== 'user' ||
        row.status !== 'success' || row.target?.documentId !== version || row.sceneId !== local.sceneId ||
        (row.userId || null) !== (local.userId || null) || (row.target.objectId ?? null) !== profile) continue
    for (const id of validIds(row.after)) completed.add(id)
  }
  function cache() {
    try { localStorage.setItem(key, JSON.stringify([...completed])) } catch { /* Journal still available. */ }
  }
  cache()
  return {
    owner, completed: [...completed],
    save(ids) {
      const previous = completed.size
      for (const id of validIds(ids)) completed.add(id)
      if (previous === completed.size) return
      cache()
      record({ domain: 'project', action: 'edu.progress',
        target: { documentId: version, ...(profile ? { objectId: profile } : {}) }, after: [...completed] })
    },
  }
}
