import { onBeforeUnmount, ref, watch } from 'vue'
import { importModelAndCreateActor } from './corona'

const labels = {
  queued: '排队中…', loading: '加载模型中…', ready: '模型已就绪',
  failed: '加载失败', creating: '创建 Actor 中…',
}

export function useModelImport(scene: () => number | null) {
  const status = ref('')
  const cancellable = ref(false)
  let controller: AbortController | undefined
  function cancel() {
    if (!cancellable.value) return
    cancellable.value = false
    status.value = '正在取消…'
    controller?.abort()
  }
  watch(scene, cancel, { flush: 'sync' })
  window.addEventListener('pagehide', cancel)
  onBeforeUnmount(() => {
    window.removeEventListener('pagehide', cancel)
    cancel()
  })

  async function run(id: number, path: string) {
    const current = controller = new AbortController()
    status.value = labels.queued
    cancellable.value = true
    try {
      return await importModelAndCreateActor(id, path, {
        signal: current.signal,
        onProgress(stage) {
          status.value = labels[stage]
          // Creation commits a scene write. Cancellation stops before this point.
          if (stage === 'creating') cancellable.value = false
        },
      })
    } catch (error) {
      if (current.signal.aborted && error === current.signal.reason) return null
      throw error
    } finally {
      controller = undefined
      cancellable.value = false
      status.value = ''
    }
  }
  return { run, status, cancel, cancellable }
}
