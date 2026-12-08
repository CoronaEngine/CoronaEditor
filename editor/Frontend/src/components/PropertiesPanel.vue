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
const physicsStatus = ref<string | null>(null)
const characterStatus = ref<string | null>(null)

const RAD_TO_DEG = 180 / Math.PI
const DEG_TO_RAD = Math.PI / 180

const ASSET_LABELS: Record<string, string> = {
  queued: '排队导入中',
  loading: '正在加载',
  ready: '已就绪',
  failed: '加载失败',
}

const MOVE_LABELS: Record<string, string> = {
  Ok: '移动成功',
  NotReady: '角色尚未准备好',
  InvalidArgument: '参数无效',
  NotFound: '没有找到对象',
  Unsupported: '当前对象不支持移动',
  Internal: '内部错误',
}

function assetLabel(value: string): string {
  return ASSET_LABELS[value] ?? value
}

function moveLabel(value: string): string {
  return MOVE_LABELS[value] ?? value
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
    physicsStatus.value = null
    corona.setActorMechanics(props.scene, props.actor, {
      ...mechanics,
      lock_linear: [...mechanics.lock_linear] as [boolean, boolean, boolean],
      lock_angular: [...mechanics.lock_angular] as [boolean, boolean, boolean],
    })
    physicsStatus.value = '物理设置已应用'
    load()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

async function doMove() {
  if (moving.value) return
  moving.value = true
  moveState.value = null
  characterStatus.value = '正在移动…'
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
      ? `移动结果：${moveLabel(moveState.value.status)}`
      : '两秒内没有收到移动结果'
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
    characterStatus.value = footBone.value
      ? `已为“${footBone.value}”设置脚部贴地`
      : '已设置脚部贴地'
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

function clearFootPlant() {
  try {
    error.value = null
    characterStatus.value = null
    corona.clearFootPlant(props.scene, props.actor, footBone.value)
    characterStatus.value = footBone.value
      ? `已取消“${footBone.value}”的脚部贴地`
      : '已取消脚部贴地'
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

onMounted(load)
</script>

<template>
  <div>
    <h2>对象 #{{ actor }}</h2>
    <p class="hint">这里可以修改对象的位置、显示、物理和角色动作；改完后点“应用修改”。</p>

    <p v-if="error" class="banner">{{ error }}</p>

    <template v-if="info">
      <div class="field">
        <label>名称</label>
        <input type="text" :value="info.name" @change="rename(($event.target as HTMLInputElement).value)" />
      </div>
      <p class="hint">名称只用于在列表里辨认这个对象，不会改变模型。</p>

      <div class="field">
        <label>位置（米）</label>
        <input v-model.number="position.x" type="number" step="0.1" title="左右位置（X 轴）" />
        <input v-model.number="position.y" type="number" step="0.1" title="上下位置（Y 轴）" />
        <input v-model.number="position.z" type="number" step="0.1" title="前后位置（Z 轴）" />
      </div>
      <p class="hint">X 是左右，Y 是上下，Z 是前后；单位是米。</p>

      <div class="field">
        <label>旋转（度）</label>
        <input v-model.number="rotation.pitch" type="number" step="1" title="绕 X 轴旋转（俯仰）" />
        <input v-model.number="rotation.yaw" type="number" step="1" title="绕 Y 轴旋转（左右转向）" />
        <input v-model.number="rotation.roll" type="number" step="1" title="绕 Z 轴旋转（侧倾）" />
      </div>
      <p class="hint">分别绕 X、Y、Z 轴旋转，单位是度；0° 表示不旋转。</p>

      <div class="field">
        <label>缩放</label>
        <input v-model.number="scale.x" type="number" step="0.1" title="左右方向缩放" />
        <input v-model.number="scale.y" type="number" step="0.1" title="上下方向缩放" />
        <input v-model.number="scale.z" type="number" step="0.1" title="前后方向缩放" />
      </div>
      <p class="hint">1 是原始大小；0.5 缩小一半，2 放大一倍。</p>

      <div class="field">
        <label>显示状态</label>
        <button @click="toggleVisible">{{ info.visible ? '隐藏' : '显示' }}</button>
      </div>

      <div class="field">
        <label>模型状态</label>
        <span class="muted">{{ assetLabel(info.asset) }}</span>
      </div>

      <h3>物理（移动与碰撞）</h3>
      <p class="hint">决定这个对象会不会掉落、被推动，或者挡住别的物体。</p>

      <div class="field">
        <label>物理类型</label>
        <select v-model="mechanics.body" style="grid-column: span 3">
          <option value="static">静态（固定不动）</option>
          <option value="dynamic">动态（受重力和碰撞）</option>
          <option value="kinematic">运动学（由代码或动画驱动）</option>
          <option value="phantom">幽灵（只检测碰撞，不阻挡）</option>
        </select>
      </div>
      <p class="hint">
        静态适合地面和墙；动态适合会掉落或被推动的物体；运动学适合按动画移动的物体；
        幽灵只用于触发，不会挡住其他物体。
      </p>

      <div class="field">
        <label>质量（千克）</label>
        <input v-model.number="mechanics.mass" type="number" step="0.1" style="grid-column: span 3" />
      </div>
      <p class="hint">数值越大越重，越难被推动。</p>

      <div class="field">
        <label>弹性（0–1）</label>
        <input v-model.number="mechanics.restitution" type="number" step="0.05" style="grid-column: span 3" />
      </div>
      <p class="hint">0 表示落地不反弹，1 表示像皮球一样完全反弹。</p>

      <div class="field">
        <label>阻尼（0–1）</label>
        <input v-model.number="mechanics.damping" type="number" step="0.01" style="grid-column: span 3" />
      </div>
      <p class="hint">数值越大，运动衰减得越慢；越接近 1 越“滑”。</p>

      <div class="field">
        <label>位置锁定</label>
        <label class="check"><input v-model="mechanics.lock_linear[0]" type="checkbox" /> X 轴</label>
        <label class="check"><input v-model="mechanics.lock_linear[1]" type="checkbox" /> Y 轴</label>
        <label class="check"><input v-model="mechanics.lock_linear[2]" type="checkbox" /> Z 轴</label>
      </div>
      <p class="hint">勾选后该方向不能移动。比如锁定 Y 轴，物体就不会上下掉落。</p>

      <div class="field">
        <label>旋转锁定</label>
        <label class="check"><input v-model="mechanics.lock_angular[0]" type="checkbox" /> X 轴</label>
        <label class="check"><input v-model="mechanics.lock_angular[1]" type="checkbox" /> Y 轴</label>
        <label class="check"><input v-model="mechanics.lock_angular[2]" type="checkbox" /> Z 轴</label>
      </div>
      <p class="hint">勾选后该方向不能转动。</p>

      <div class="toolbar">
        <button @click="applyMechanics">应用物理设置</button>
      </div>
      <p v-if="physicsStatus" class="hint">{{ physicsStatus }}</p>

      <h3>角色控制</h3>
      <p class="hint">用于带骨骼的角色；普通模型可以不改这一节。</p>

      <div class="field">
        <label>水平移动</label>
        <input v-model.number="move.x" type="number" step="0.1" title="左右速度（X 轴，米/秒）" />
        <input v-model.number="move.z" type="number" step="0.1" title="前后速度（Z 轴，米/秒）" />
        <button :disabled="moving" @click="doMove">移动</button>
      </div>
      <p class="hint">X 是左右速度，Z 是前后速度，单位是米/秒。</p>

      <div class="field">
        <label>跳跃</label>
        <label class="check" style="grid-column: span 3">
          <input v-model="move.jump" type="checkbox" /> 本次移动时起跳
        </label>
      </div>

      <p v-if="moveState" class="hint">
        移动结果：{{ moveLabel(moveState.status) }}；{{
          moveState.grounded ? '已经着地' : '还在空中'
        }}；{{ moveState.collided ? '发生了碰撞' : '没有碰撞' }}。
      </p>
      <p v-if="characterStatus" class="hint">{{ characterStatus }}</p>

      <div class="field">
        <label>脚部贴地</label>
        <input v-model="footBone" type="text" placeholder="骨骼名称，例如 foot_l" />
        <input v-model.number="foot.chain" type="number" min="2" max="64" title="骨骼链长度（2–64）" />
        <button @click="applyFootPlant">设置贴地</button>
      </div>
      <p class="hint">输入脚部骨骼的名称，并设置骨骼链长度；数值越大，影响范围越广。</p>

      <div class="field">
        <label>贴地参数</label>
        <input v-model.number="foot.damping" type="number" step="0.01" title="贴地强度" />
        <input v-model.number="foot.decay" type="number" step="0.05" title="回弹衰减" />
        <button @click="clearFootPlant">取消贴地</button>
      </div>
      <p class="hint">贴地强度越大，脚越贴近地面；回弹衰减越大，回弹越慢。</p>

      <p class="hint">修改位置、旋转或缩放后，需要点“应用修改”才会写入场景。</p>
      <div class="toolbar">
        <button class="primary" @click="applyTransform">应用修改</button>
        <button @click="load">放弃修改并重新读取</button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.hint {
  margin: -4px 0 12px;
  color: var(--muted);
  font-size: 11px;
  line-height: 1.55;
}

.check {
  display: flex;
  align-items: center;
  gap: 4px;
}
</style>
