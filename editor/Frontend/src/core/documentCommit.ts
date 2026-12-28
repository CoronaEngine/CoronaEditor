export interface DocumentWrite {
  method: 'ui.save' | 'blueprint.save'
  revision: string
  [key: string]: unknown
}

export interface CommitResult {
  transactionId: string
  results: { revision: string; updated_at?: number; saved?: boolean; id?: string }[]
}

export interface PreparedDocument {
  edit: DocumentWrite
  lock(): void
  accept(result: CommitResult['results'][number]): void
  release(): void
}

export async function commitDocuments(documents: PreparedDocument[],
  send: (edits: DocumentWrite[]) => Promise<CommitResult>) {
  if (!documents.length || documents.some(d => !d.edit.revision)) throw Error('缺少文档版本，请先重新载入')
  const edits: DocumentWrite[] = JSON.parse(JSON.stringify(documents.map(d => d.edit)))
  try {
    for (const doc of documents) doc.lock()
    const { transactionId, results } = await send(edits)
    verifyCommit(edits, { transactionId, results })
    documents.forEach((doc, i) => doc.accept(results[i]))
    return transactionId
  } finally {
    for (const doc of documents) doc.release()
  }
}

export function verifyCommit(edits: DocumentWrite[], { transactionId, results }: CommitResult) {
  if (!transactionId || results?.length !== edits.length || edits.some((edit, i) => {
    const result = results[i]
    return !result?.revision || (edit.method === 'ui.save' ? result.saved !== true :
      result.id !== edit.id || typeof result.updated_at !== 'number')
  })) throw Error('无法核对事务结果，请检查存档版本')
}
