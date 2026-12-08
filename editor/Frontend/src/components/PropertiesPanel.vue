<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import {
  corona,
  type ActorInfo,
  type MechanicsState,
  type MoveState,
  type Vec3Json,
} from '../corona'

const props = defineProps<{ scene: number; actor: number }>()
const emit = defineEmits<{ (e: 'changed'): void }>()

const info = ref<ActorInfo | null>(null)
const error = ref<string | null>(null)
const position = reactive({ x: 0, y: 0, z: 0 })
const rotation = reactive({ pitch: 0, yaw: 0, roll: 0 })
const scale = reactive({ x: 1, y: 1, z: 1 })
const mechanics = reactive<MechanicsState>({
  body: 'dynamic',
  mass: 1,
  restitution: 0.8,
  damping: 0.99,
  lock_linear: [false, false, false],
  lock_angular: [false, false, false],
})
const move = reactive({ x: 0, z: 0, jump: false })
const moveState = ref<MoveState | null>(null)
const moving = ref(false)
const footBone = ref('')
const foot = reactive({ chain: 3, damping: 0.88, decay: 0.8 })
const characterStatus = ref<string | null>(null)

const RAD_TO_DEG = 180 / Math.PI
const DEG_TO_RAD = Math.PI / 180

function copy(value: Vec3Json | undefined, fallback: number) {
  return { x: value?.[0] ?? fallback, y: value?.[1] ?? fallback, z: value?.[2] ?? fallback }
}

function load() {
  try {
    error.value = null
    const actor = corona.actorInfo(props.scene, props.actor)
    info.value = actor
    Object.assign(position, copy(actor.transform.position, 0))
    Object.assign(scale, copy(actor.transform.scale, 1))
    const euler = actor.transform.rotation
    rotation.pitch = (euler?.pitch ?? 0) * RAD_TO_DEG
    rotation.yaw = (euler?.yaw ?? 0) * RAD_TO_DEG
    rotation.roll = (euler?.roll ?? 0) * RAD_TO_DEG
    // No body still answers with defaults; applying the section returns NotFound and shows the
    // banner, so the panel can stay visible without a separate "has body" query.
    Object.assign(mechanics, corona.actorMechanics(props.scene, props.actor))
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

function applyTransform() {
  try {
    error.value = null
    corona.setTransform(props.scene, props.actor, {
      position: [position.x, position.y, position.z],
      rotation: {
        pitch: rotation.pitch * DEG_TO_RAD,
        yaw: rotation.yaw * DEG_TO_RAD,
        roll: rotation.roll * DEG_TO_RAD,
      },
      scale: [scale.x, scale.y, scale.z],
    })
    emit('changed')
    load()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

function toggleVisible() {
  try {
    error.value = null
    corona.setVisible(props.scene, props.actor, !info.value?.visible)
    emit('changed')
    load()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

function rename(name: string) {
  try {
    error.value = null
    corona.setActorName(props.scene, props.actor, name)
    emit('changed')
    load()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

function applyMechanics() {
  try {
    error.value = null
    characterStatus.value = null
    corona.setActorMechanics(props.scene, props.actor, {
      ...mechanics,
      lock_linear: [...mechanics.lock_linear] as [boolean, boolean, boolean],
      lock_angular: [...mechanics.lock_angular] as [boolean, boolean, boolean],
    })
    characterStatus.value = '刚体参数已提交'
    load()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

async function doMove() {
  if (moving.value) return
  moving.value = true
  moveState.value = null
  characterStatus.value = '移动中…'
  try {
    error.value = null
    corona.moveActor(props.scene, props.actor, {
      velocity: [move.x, 0, move.z],
      jump: move.jump,
      dt: 1 / 60,
    })
    const deadline = Date.now() + 2000
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 50))
      const state = corona.actorMoveState(props.scene, props.actor)
      moveState.value = state
      if (state.status !== 'NotReady') break
    }
    characterStatus.value = moveState.value
      ? `移动：${moveState.value.status}`
      : '移动未在 2s 内完成'
  } catch (e) {
    characterStatus.value = null
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    moving.value = false
  }
}

function applyFootPlant() {
  try {
    error.value = null
    characterStatus.value = null
    corona.setFootPlant(
      props.scene,
      props.actor,
      footBone.value,
      foot.chain,
      foot.damping,
      foot.decay,
    )
    characterStatus.value = `FootPlant 已提交：${footBone.value}`
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

function clearFootPlant() {
  try {
    error.value = null
    characterStatus.value = null
    corona.clearFootPlant(props.scene, props.actor, footBone.value)
    characterStatus.value = `FootPlant 已清除：${footBone.value}`
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

onMounted(load)
</script>

<template>
  <div>
    <h2>Actor #{{ actor }}</h2>

    <p v-if="error" class="banner">{{ error }}</p>

    <template v-if="info">
      <div class="field">
        <label>名称</label>
        <input type="text" :value="info.name" @change="rename(($event.target as HTMLInputElement).value)" />
      </div>

      <div class="field">
        <label>位置</label>
        <input v-model.number="position.x" type="number" step="0.1" />
        <input v-model.number="position.y" type="number" step="0.1" />
        <input v-model.number="position.z" type="number" step="0.1" />
      </div>

      <div class="field">
        <label>旋转°</label>
        <input v-model.number="rotation.pitch" type="number" step="1" title="pitch (绕 X)" />
        <input v-model.number="rotation.yaw" type="number" step="1" title="yaw (绕 Y)" />
        <input v-model.number="rotation.roll" type="number" step="1" title="roll (绕 Z)" />
      </div>

      <div class="field">
        <label>缩放</label>
        <input v-model.number="scale.x" type="number" step="0.1" />
        <input v-model.number="scale.y" type="number" step="0.1" />
        <input v-model.number="scale.z" type="number" step="0.1" />
      </div>

      <div class="field">
        <label>可见</label>
        <button @click="toggleVisible">{{ info.visible ? '隐藏' : '显示' }}</button>
      </div>

      <div class="field">
        <label>资产</label>
        <span class="muted">{{ info.asset }}</span>
      </div>

      <h3>物理</h3>
      <div class="field">
        <label>刚体</label>
        <select v-model="mechanics.body">
          <option value="static">static</option>
          <option value="dynamic">dynamic</option>
          <option value="kinematic">kinematic</option>
          <option value="phantom">phantom</option>
        </select>
        <input v-model.number="mechanics.mass" type="number" step="0.1" title="质量" />
        <input v-model.number="mechanics.restitution" type="number" step="0.05" title="恢复" />
      </div>
      <div class="field">
        <label>阻尼</label>
        <input v-model.number="mechanics.damping" type="number" step="0.01" />
        <button @click="applyMechanics">应用刚体</button>
      </div>
      <div class="field">
        <label>轴锁</label>
        <label class="muted"><input v-model="mechanics.lock_linear[0]" type="checkbox" /> Lx</label>
        <label class="muted"><input v-model="mechanics.lock_linear[1]" type="checkbox" /> Ly</label>
        <label class="muted"><input v-model="mechanics.lock_linear[2]" type="checkbox" /> Lz</label>
      </div>
      <div class="field">
        <label>角锁</label>
        <label class="muted"><input v-model="mechanics.lock_angular[0]" type="checkbox" /> Ax</label>
        <label class="muted"><input v-model="mechanics.lock_angular[1]" type="checkbox" /> Ay</label>
        <label class="muted"><input v-model="mechanics.lock_angular[2]" type="checkbox" /> Az</label>
      </div>

      <h3>角色</h3>
      <div class="field">
        <label>移动</label>
        <input v-model.number="move.x" type="number" step="0.1" title="世界 X 速度" />
        <input v-model.number="move.z" type="number" step="0.1" title="世界 Z 速度" />
        <button :disabled="moving" @click="doMove">移动</button>
      </div>
      <div class="field">
        <label>跳跃</label>
        <input v-model="move.jump" type="checkbox" style="width: auto; justify-self: start" />
      </div>
      <p v-if="moveState" class="muted">
        移动：{{ moveState.status }} / grounded {{ moveState.grounded }} / collided
        {{ moveState.collided }}
      </p>
      <div class="field">
        <label>脚 IK</label>
        <input v-model="footBone" type="text" placeholder="bone" />
        <input v-model.number="foot.chain" type="number" min="2" max="64" title="链长" />
        <button @click="applyFootPlant">设置</button>
      </div>
      <div class="field">
        <label>脚参数</label>
        <input v-model.number="foot.damping" type="number" step="0.01" />
        <input v-model.number="foot.decay" type="number" step="0.05" />
        <button @click="clearFootPlant">清除</button>
      </div>
      <p v-if="characterStatus" class="muted">{{ characterStatus }}</p>

      <div class="toolbar">
        <button class="primary" @click="applyTransform">应用变换</button>
        <button @click="load">重新读取</button>
      </div>
    </template>
  </div>
</template>
