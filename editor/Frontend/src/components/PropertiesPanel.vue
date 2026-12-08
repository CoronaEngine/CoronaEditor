<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import {
  corona,
  type ActorInfo,
  type MechanicsState,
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
const footBone = ref('')
const foot = reactive({ chain: 3, damping: 0.88, decay: 0.8 })

const RAD_TO_DEG = 180 / Math.PI
const DEG_TO_RAD = Math.PI / 180

const ASSET_LABELS: Record<string, string> = {
  queued: '排队导入中',
  loading: '正在加载',
  ready: '已就绪',
  failed: '加载失败',
}

function assetLabel(value: string): string {
  return ASSET_LABELS[value] ?? value
}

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
    corona.setActorMechanics(props.scene, props.actor, {
      ...mechanics,
      lock_linear: [...mechanics.lock_linear] as [boolean, boolean, boolean],
      lock_angular: [...mechanics.lock_angular] as [boolean, boolean, boolean],
    })
    load()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

function applyFootPlant() {
  try {
    error.value = null
    corona.setFootPlant(
      props.scene,
      props.actor,
      footBone.value,
      foot.chain,
      foot.damping,
      foot.decay,
    )
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

function clearFootPlant() {
  try {
    error.value = null
    corona.clearFootPlant(props.scene, props.actor, footBone.value)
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
      <h3>模型</h3>
      <div class="field">
        <label>名称</label>
        <input type="text" :value="info.name" @change="rename(($event.target as HTMLInputElement).value)" />
      </div>
      <div class="field">
        <label>可见</label>
        <button @click="toggleVisible">{{ info.visible ? '隐藏' : '显示' }}</button>
      </div>
      <div class="field">
        <label>资产状态</label>
        <span class="muted">{{ assetLabel(info.asset) }}</span>
      </div>

      <h3>变换</h3>
      <div class="field">
        <label>位置</label>
        <input v-model.number="position.x" type="number" step="0.1" />
        <input v-model.number="position.y" type="number" step="0.1" />
        <input v-model.number="position.z" type="number" step="0.1" />
      </div>
      <div class="field">
        <label>旋转°</label>
        <input v-model.number="rotation.pitch" type="number" step="1" />
        <input v-model.number="rotation.yaw" type="number" step="1" />
        <input v-model.number="rotation.roll" type="number" step="1" />
      </div>
      <div class="field">
        <label>缩放</label>
        <input v-model.number="scale.x" type="number" step="0.1" />
        <input v-model.number="scale.y" type="number" step="0.1" />
        <input v-model.number="scale.z" type="number" step="0.1" />
      </div>

      <h3>IK 测试</h3>
      <div class="field">
        <label>末端骨骼</label>
        <input v-model="footBone" type="text" />
      </div>
      <div class="field">
        <label>链长</label>
        <input v-model.number="foot.chain" type="number" min="2" max="64" />
      </div>
      <div class="field">
        <label>阻尼</label>
        <input v-model.number="foot.damping" type="number" step="0.01" />
      </div>
      <div class="field">
        <label>回弹衰减</label>
        <input v-model.number="foot.decay" type="number" step="0.05" />
      </div>
      <div class="toolbar">
        <button @click="applyFootPlant">应用</button>
        <button @click="clearFootPlant">清除</button>
      </div>

      <h3>物理</h3>
      <div class="field">
        <label>物体类型</label>
        <select v-model="mechanics.body">
          <option value="dynamic">动态</option>
          <option value="kinematic">运动学</option>
          <option value="static">静态</option>
          <option value="phantom">幽灵</option>
        </select>
      </div>
      <div class="field">
        <label>质量</label>
        <input v-model.number="mechanics.mass" type="number" step="0.1" />
      </div>
      <div class="field">
        <label>弹性</label>
        <input v-model.number="mechanics.restitution" type="number" step="0.05" />
      </div>
      <div class="field">
        <label>阻尼</label>
        <input v-model.number="mechanics.damping" type="number" step="0.01" />
      </div>
      <div class="field">
        <label>锁定移动</label>
        <label class="muted"><input v-model="mechanics.lock_linear[0]" type="checkbox" /> X</label>
        <label class="muted"><input v-model="mechanics.lock_linear[1]" type="checkbox" /> Y</label>
        <label class="muted"><input v-model="mechanics.lock_linear[2]" type="checkbox" /> Z</label>
      </div>
      <div class="field">
        <label>锁定旋转</label>
        <label class="muted"><input v-model="mechanics.lock_angular[0]" type="checkbox" /> X</label>
        <label class="muted"><input v-model="mechanics.lock_angular[1]" type="checkbox" /> Y</label>
        <label class="muted"><input v-model="mechanics.lock_angular[2]" type="checkbox" /> Z</label>
      </div>
      <div class="toolbar">
        <button @click="applyMechanics">应用刚体</button>
      </div>

      <div class="toolbar">
        <button class="primary" @click="applyTransform">应用变换</button>
        <button @click="load">重新读取</button>
      </div>
    </template>
  </div>
</template>
