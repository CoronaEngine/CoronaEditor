<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import {
  corona,
  type ActorInfo,
  type MechanicsState,
  type Vec3Json,
} from '../corona'

const props = defineProps<{ scene: number; actor: number }>()
const emit = defineEmits<{ (e: 'changed'): void }>()

const info = ref<Pick<ActorInfo, 'name' | 'has_body' | 'transform'> | null>(null)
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
const aliasDraft = ref('')

const RAD_TO_DEG = 180 / Math.PI
const DEG_TO_RAD = Math.PI / 180

/** 老对象可能没有刚体（引擎的刚体是创建时 opt-in）；缺字段时按有刚体处理。 */
const hasBody = computed(() => info.value?.has_body !== false)

function copy(value: Vec3Json | undefined, fallback: number) {
  return { x: value?.[0] ?? fallback, y: value?.[1] ?? fallback, z: value?.[2] ?? fallback }
}

let revision = 0
async function load() {
  const current = ++revision
  try {
    error.value = null
    const actor = await corona.actorProperties(props.scene, props.actor)
    if (current !== revision) return
    info.value = actor
    aliasDraft.value = actor.name
    Object.assign(position, copy(actor.transform.position, 0))
    Object.assign(scale, copy(actor.transform.scale, 1))
    const euler = actor.transform.rotation
    rotation.pitch = (euler?.pitch ?? 0) * RAD_TO_DEG
    rotation.yaw = (euler?.yaw ?? 0) * RAD_TO_DEG
    rotation.roll = (euler?.roll ?? 0) * RAD_TO_DEG
    if (actor.has_body !== false) {
      const state = await corona.actorMechanics(props.scene, props.actor)
      if (current === revision) Object.assign(mechanics, state)
    }
  } catch (e) {
    if (current !== revision) return
    error.value = e instanceof Error ? e.message : String(e)
  }
}

async function applyTransform() {
  try {
    error.value = null
    await corona.setTransform(props.scene, props.actor, {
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

function commitAlias() {
  if (!aliasDraft.value.trim()) {
    load()
    return
  }
  rename(aliasDraft.value)
}

async function rename(name: string) {
  try {
    error.value = null
    await corona.setActorName(props.scene, props.actor, name)
    emit('changed')
    load()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

async function applyMechanics() {
  if (!hasBody.value) {
    error.value = '该对象没有物理刚体，物理参数不可改'
    return
  }
  try {
    error.value = null
    await corona.setActorMechanics(props.scene, props.actor, {
      ...mechanics,
      lock_linear: [...mechanics.lock_linear] as [boolean, boolean, boolean],
      lock_angular: [...mechanics.lock_angular] as [boolean, boolean, boolean],
    })
    load()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

async function applyFootPlant() {
  if (!footBone.value.trim()) return
  if (!hasBody.value) {
    error.value = '该对象没有物理刚体，脚部 IK 不可用'
    return
  }
  try {
    error.value = null
    await corona.setFootPlant(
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

async function clearFootPlant() {
  try {
    error.value = null
    await corona.clearFootPlant(props.scene, props.actor, footBone.value)
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

// Actor 切换时同一个组件实例会被复用：必须跟着 props 重新读一次，否则面板停在旧对象上。
watch(() => [props.scene, props.actor], () => { info.value = null; void load() }, { immediate: true })
</script>

<template>
  <div>
    <p v-if="error" class="banner">{{ error }}</p>

    <template v-if="info">
      <header class="object-head">
        <span class="object-head__type">模型</span>
        <span class="object-head__name">{{ info.name }}</span>
      </header>

      <section class="section">
        <div class="section__title">模型</div>
        <div class="field field--single">
          <span class="field__label">名称</span>
          <input
            class="input"
            v-model="aliasDraft"
            type="text"
            @change="commitAlias"
            @keydown.enter.prevent="commitAlias"
          />
        </div>
      </section>

      <section class="section">
        <div class="section__title">变换</div>
        <div class="field">
          <span class="field__label">位置</span>
          <label class="axis">
            <i class="axis__key">X</i>
            <input v-model.number="position.x" type="number" step="0.1" @change="applyTransform" />
          </label>
          <label class="axis">
            <i class="axis__key">Y</i>
            <input v-model.number="position.y" type="number" step="0.1" @change="applyTransform" />
          </label>
          <label class="axis">
            <i class="axis__key">Z</i>
            <input v-model.number="position.z" type="number" step="0.1" @change="applyTransform" />
          </label>
        </div>
        <div class="field">
          <span class="field__label">旋转°</span>
          <label class="axis">
            <i class="axis__key">X</i>
            <input v-model.number="rotation.pitch" type="number" step="1" @change="applyTransform" />
          </label>
          <label class="axis">
            <i class="axis__key">Y</i>
            <input v-model.number="rotation.yaw" type="number" step="1" @change="applyTransform" />
          </label>
          <label class="axis">
            <i class="axis__key">Z</i>
            <input v-model.number="rotation.roll" type="number" step="1" @change="applyTransform" />
          </label>
        </div>
        <div class="field">
          <span class="field__label">缩放</span>
          <label class="axis">
            <i class="axis__key">X</i>
            <input v-model.number="scale.x" type="number" step="0.1" @change="applyTransform" />
          </label>
          <label class="axis">
            <i class="axis__key">Y</i>
            <input v-model.number="scale.y" type="number" step="0.1" @change="applyTransform" />
          </label>
          <label class="axis">
            <i class="axis__key">Z</i>
            <input v-model.number="scale.z" type="number" step="0.1" @change="applyTransform" />
          </label>
        </div>
      </section>

      <section class="section">
        <div class="section__title">脚部 IK</div>
        <p v-if="!hasBody" class="hint">该对象没有物理刚体（创建时未启用），脚部 IK 需要刚体驱动。</p>
        <fieldset class="section__fields" :disabled="!hasBody">
        <div class="field field--single">
          <span class="field__label">末端效应器</span>
          <input class="input" v-model="footBone" type="text" @change="applyFootPlant" />
        </div>
        <div class="field field--pair">
          <span class="field__label">骨骼链长度</span>
          <input
            class="input"
            v-model.number="foot.chain"
            type="number"
            min="2"
            max="64"
            @change="applyFootPlant"
          />
          <span class="field__label">阻尼系数</span>
          <input
            class="input"
            v-model.number="foot.damping"
            type="number"
            step="0.01"
            @change="applyFootPlant"
          />
        </div>
        <div class="actions">
          <button class="btn" @click="clearFootPlant">清除</button>
        </div>
        </fieldset>
      </section>

      <section class="section">
        <div class="section__title">物理</div>
        <p v-if="!hasBody" class="hint">该对象没有物理刚体（创建时未启用），物理参数不可改；新建或重新导入的对象会自动带刚体。</p>
        <fieldset class="section__fields" :disabled="!hasBody">
        <div class="field field--single">
          <span class="field__label">刚体类型</span>
          <select class="select" v-model="mechanics.body" @change="applyMechanics">
            <option value="dynamic">动态</option>
            <option value="kinematic">运动学</option>
            <option value="static">静态</option>
            <option value="phantom">幽灵</option>
          </select>
        </div>
        <div class="field field--pair">
          <span class="field__label">质量（kg）</span>
          <input
            class="input"
            v-model.number="mechanics.mass"
            type="number"
            step="0.1"
            @change="applyMechanics"
          />
          <span class="field__label">恢复系数</span>
          <input
            class="input"
            v-model.number="mechanics.restitution"
            type="number"
            step="0.05"
            @change="applyMechanics"
          />
        </div>
        <div class="field field--single">
          <span class="field__label">阻尼系数</span>
          <input
            class="input"
            v-model.number="mechanics.damping"
            type="number"
            step="0.01"
            @change="applyMechanics"
          />
        </div>
        <div class="field">
          <span class="field__label">线性锁定</span>
          <label class="check">
            <input v-model="mechanics.lock_linear[0]" type="checkbox" @change="applyMechanics" />
            X
          </label>
          <label class="check">
            <input v-model="mechanics.lock_linear[1]" type="checkbox" @change="applyMechanics" />
            Y
          </label>
          <label class="check">
            <input v-model="mechanics.lock_linear[2]" type="checkbox" @change="applyMechanics" />
            Z
          </label>
        </div>
        <div class="field">
          <span class="field__label">角度锁定</span>
          <label class="check">
            <input v-model="mechanics.lock_angular[0]" type="checkbox" @change="applyMechanics" />
            X
          </label>
          <label class="check">
            <input v-model="mechanics.lock_angular[1]" type="checkbox" @change="applyMechanics" />
            Y
          </label>
          <label class="check">
            <input v-model="mechanics.lock_angular[2]" type="checkbox" @change="applyMechanics" />
            Z
          </label>
        </div>
        </fieldset>
      </section>
    </template>
  </div>
</template>


