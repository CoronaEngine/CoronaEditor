/** Serializes writes per document so two saves of the same graph cannot interleave. */

export interface SaveQueue {
  run<T>(key: string, task: () => Promise<T>): Promise<T>
}

export function createSaveQueue(): SaveQueue {
  const tails = new Map<string, Promise<unknown>>()

  return {
    run<T>(key: string, task: () => Promise<T>): Promise<T> {
      const previous = tails.get(key) ?? Promise.resolve()
      // Run even when the previous task failed: one failed save must not wedge the document.
      const next = previous.then(task, task)
      const tail = next.then(
        () => undefined,
        () => undefined,
      )
      tails.set(key, tail)
      void tail.then(() => {
        if (tails.get(key) === tail) tails.delete(key)
      })
      return next
    },
  }
}
