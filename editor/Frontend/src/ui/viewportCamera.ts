import { corona, type CameraInfo } from '../corona'

const initialPose: CameraInfo['pose'] = {
  position: [2.5, 1.5, -3.5], forward: [-0.5, -0.25, 1], world_up: [0, 1, 0], fov: 60,
}

/** Only automatic viewport cameras are coalesced. Panel clicks are separate edits. */
export function createViewportCamera(handlers: {
  read: (pose: CameraInfo['pose']) => void
  write: (scene: number, camera: number) => void
  created: () => void
  failed: (reason: unknown) => void
}) {
  const pending = new Map<number, { applyView: boolean }>()
  let selected: number | null = null

  function activeCamera(scene: number) {
    const cameras = corona.listCameras(scene)
    return cameras.find(camera => camera.active) ?? cameras[0]
  }

  async function update(applyView: boolean) {
    const scene = selected
    if (scene === null) return
    const existing = pending.get(scene)
    if (existing) {
      // Read the latest pose once when creation finishes, even after many rAF ticks.
      existing.applyView ||= applyView
      return
    }

    try {
      const active = activeCamera(scene)
      if (active) {
        if (applyView) handlers.write(scene, active.id)
        else handlers.read(active.pose)
        return
      }
    } catch (reason) {
      // An existing camera can disappear during interactive movement.
      if (!applyView) handlers.failed(reason)
      return
    }

    const request = { applyView }
    pending.set(scene, request)
    try {
      if (!applyView) handlers.read(initialPose)
      const id = await corona.createCamera(scene, {
        pose: initialPose,
        view: { open: true, width: 1280, height: 720 },
      })
      if (selected !== scene || pending.get(scene) !== request) return
      const current = corona.listCameras(scene)
      const other = current.find(camera => camera.active && camera.id !== id)
      if (other) {
        // A user may have activated another camera while the default was pending.
        handlers.read(other.pose)
      } else {
        corona.setActiveCamera(scene, id)
        if (request.applyView) handlers.write(scene, id)
      }
      handlers.created()
    } catch (reason) {
      if (selected === scene && pending.get(scene) === request) handlers.failed(reason)
    } finally {
      if (pending.get(scene) === request) pending.delete(scene)
    }
  }

  return {
    select(scene: number | null) {
      if (selected !== null && selected !== scene) {
        const previous = pending.get(selected)
        if (previous) previous.applyView = false
      }
      if (scene !== selected && scene !== null && pending.has(scene)) handlers.read(initialPose)
      selected = scene
      return update(false)
    },
    // Mouse look and strafing share the active camera's horizontal projection.
    // Refresh on each gesture so switching cameras in the same scene works.
    beginNavigation() {
      if (selected === null) return 1
      try {
        const camera = activeCamera(selected)
        if (camera) handlers.read(camera.pose)
        return camera?.projection?.mirrored ? -1 : 1
      } catch (reason) {
        handlers.failed(reason)
        return 1
      }
    },
    apply: () => update(true),
    reset() {
      selected = null
      pending.clear()
    },
  }
}
