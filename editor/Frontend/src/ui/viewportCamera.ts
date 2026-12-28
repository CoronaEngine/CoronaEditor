import { corona, type CameraInfo } from '../corona'

const initialPose: CameraInfo['pose'] = {
  position: [2.5, 1.5, -3.5], forward: [-0.5, -0.25, 1], world_up: [0, 1, 0], fov: 60,
}

/** Only automatic viewport cameras are coalesced. Panel clicks are separate edits. */
export function createViewportCamera(handlers: {
  projection?: (projection: CameraInfo['projection']) => void
  read: (pose: CameraInfo['pose']) => void
  write: (scene: number, camera: number) => void | Promise<void>
  created: () => void
  failed: (reason: unknown) => void
}) {
  const pending = new Map<number, { applyView: boolean }>()
  let selected: number | null = null

  async function update(applyView: boolean, navigation = false) {
    const scene = selected
    if (scene === null) return
    const existing = pending.get(scene)
    if (existing) {
      // Read the latest pose once when creation finishes, even after many rAF ticks.
      existing.applyView ||= applyView
      return
    }

    const request = { applyView }
    pending.set(scene, request)
    const current = () => selected === scene && pending.get(scene) === request
    const write = async (id: number) => {
      // Collapse input during a native write to the latest pose.
      while (current() && request.applyView) {
        request.applyView = false
        await handlers.write(scene, id)
      }
    }
    try {
      const cameras = await corona.listCameras(scene)
      if (!current()) return
      const active = cameras.find(camera => camera.active) ?? cameras[0]
      if (active) {
        handlers.projection?.(active.projection)
        if (request.applyView) {
          try { await write(active.id) }
          catch (reason) {
            if (current()) handlers.read(active.pose)
            throw reason
          }
        } else handlers.read(active.pose)
        return
      }
      if (navigation && !request.applyView) return
      handlers.projection?.(undefined)
      if (!request.applyView) handlers.read(initialPose)
      const id = await corona.createCamera(scene, {
        pose: initialPose,
        view: { open: true, width: 1280, height: 720 },
      })
      if (!current()) return
      const views = await corona.listCameras(scene)
      if (!current()) return
      const other = views.find(camera => camera.active && camera.id !== id)
      if (other) {
        handlers.projection?.(other.projection)
        handlers.read(other.pose)
      } else {
        await corona.setActiveCamera(scene, id)
        await write(id)
      }
      if (current()) handlers.created()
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
    beginNavigation: () => update(false, true),
    apply: () => update(true),
    reset() {
      selected = null
      pending.clear()
    },
  }
}
