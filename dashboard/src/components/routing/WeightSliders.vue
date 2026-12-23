<script setup lang="ts">
import { computed } from 'vue';
import type { WeightMode } from '@/types/routing';

export interface WeightDraft {
  speedWeight: number;
  costWeight: number;
  qualityWeight: number;
  preferenceWeight: number;
  windowPenalty: number;
  mode: WeightMode;
}

const props = defineProps<{
  modelValue: WeightDraft;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: WeightDraft];
}>();

const dimensions: readonly {
  readonly key: keyof Omit<WeightDraft, 'mode'>;
  readonly label: string;
  readonly color: string;
}[] = [
  { key: 'speedWeight', label: '速度', color: '#6366f1' },
  { key: 'costWeight', label: '成本', color: '#34d399' },
  { key: 'qualityWeight', label: '质量', color: '#fbbf24' },
  { key: 'preferenceWeight', label: '偏好', color: '#a78bfa' },
  { key: 'windowPenalty', label: '窗口惩罚', color: '#94a3b8' },
];

const totalSum = computed(
  () =>
    props.modelValue.speedWeight +
    props.modelValue.costWeight +
    props.modelValue.qualityWeight +
    props.modelValue.preferenceWeight +
    props.modelValue.windowPenalty,
);

const isValid = computed(() => totalSum.value === 100);

function updateField(key: keyof Omit<WeightDraft, 'mode'>, raw: number): void {
  const clamped = Math.max(0, Math.min(100, Math.round(Number(raw) || 0)));
  emit('update:modelValue', {
    ...props.modelValue,
    [key]: clamped,
  });
}

function updateMode(mode: WeightMode): void {
  emit('update:modelValue', {
    ...props.modelValue,
    mode,
  });
}
</script>

<template>
  <div class="sliders-wrap">
    <div v-for="dim in dimensions" :key="dim.key" class="slider-row">
      <label class="slider-label">{{ dim.label }}</label>
      <input
        type="range"
        min="0"
        max="100"
        class="range-input"
        :value="modelValue[dim.key]"
        @input="updateField(dim.key, Number(($event.target as HTMLInputElement).value))"
      />
      <input
        type="number"
        min="0"
        max="100"
        class="num-box mono"
        :data-testid="`weight-input-${dim.key}`"
        :value="modelValue[dim.key]"
        @input="updateField(dim.key, Number(($event.target as HTMLInputElement).value))"
      />
      <div class="mini-bar">
        <div
          class="mini-fill"
          :style="{ width: `${modelValue[dim.key]}%`, background: dim.color }"
        />
      </div>
    </div>

    <div class="sum-banner" :class="{ invalid: !isValid }" data-testid="weight-sum-banner">
      <span>权重总和：</span>
      <strong class="mono">{{ totalSum }}</strong>
      <span v-if="isValid" class="ok-txt">✓ 合计正确</span>
      <span v-else class="err-txt">✕ 必须等于 100（差值 {{ 100 - totalSum }}）</span>
    </div>

    <div class="mode-title">选型模式</div>
    <div class="mode-grid">
      <button
        type="button"
        class="mode-card"
        :class="{ active: modelValue.mode === 'deterministic' }"
        data-testid="mode-deterministic"
        @click="updateMode('deterministic')"
      >
        <div class="mode-head">
          <span class="radio-dot" :class="{ checked: modelValue.mode === 'deterministic' }" />
          <strong>确定性 (deterministic)</strong>
        </div>
        <p>始终选择最高分模型，结果稳定可预期。</p>
      </button>

      <button
        type="button"
        class="mode-card"
        :class="{ active: modelValue.mode === 'weighted_roulette' }"
        data-testid="mode-weighted-roulette"
        @click="updateMode('weighted_roulette')"
      >
        <div class="mode-head">
          <span class="radio-dot" :class="{ checked: modelValue.mode === 'weighted_roulette' }" />
          <strong>加权轮盘 (weighted_roulette)</strong>
        </div>
        <p>按 softmax 概率采样，平衡负载与成本。</p>
      </button>
    </div>
  </div>
</template>

<style scoped>
.sliders-wrap {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.slider-row {
  display: grid;
  grid-template-columns: 90px 1fr 68px 130px;
  align-items: center;
  gap: 16px;
}

.slider-label {
  font-size: 13.5px;
  color: #cbd5e1;
}

.range-input {
  width: 100%;
  accent-color: var(--primary);
  cursor: pointer;
}

.num-box {
  width: 68px;
  background: var(--bg-input);
  border: 1px solid var(--border-strong);
  color: #fff;
  padding: 6px 8px;
  border-radius: 6px;
  text-align: center;
  font-size: 13px;
}

.mini-bar {
  height: 7px;
  border-radius: 4px;
  background: #232738;
  overflow: hidden;
}

.mini-fill {
  height: 100%;
  border-radius: 4px;
  transition: width 0.15s ease;
}

.sum-banner {
  background: #131520;
  border: 1px solid var(--border);
  border-radius: 9px;
  padding: 12px 16px;
  font-size: 13.5px;
  display: flex;
  align-items: center;
  gap: 8px;
}

.sum-banner strong {
  font-size: 16px;
  color: var(--green);
}

.sum-banner.invalid {
  border-color: rgba(248, 113, 113, 0.45);
  background: rgba(248, 113, 113, 0.08);
}

.sum-banner.invalid strong {
  color: var(--red);
}

.ok-txt {
  color: var(--green);
  font-size: 12.5px;
}

.err-txt {
  color: var(--red);
  font-size: 12.5px;
}

.mode-title {
  font-size: 13px;
  color: #cbd5e1;
  margin-top: 4px;
}

.mode-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}

.mode-card {
  text-align: left;
  background: #141621;
  border: 1px solid var(--border-strong);
  border-radius: 10px;
  padding: 16px 18px;
  cursor: pointer;
  transition: border-color 0.18s ease, background 0.18s ease;
}

.mode-card.active {
  border-color: var(--primary);
  background: rgba(99, 102, 241, 0.09);
}

.mode-head {
  display: flex;
  align-items: center;
  gap: 10px;
  color: #fff;
  font-size: 14px;
  margin-bottom: 6px;
}

.radio-dot {
  width: 15px;
  height: 15px;
  border-radius: 50%;
  border: 2px solid var(--text-dim);
  display: inline-block;
  position: relative;
}

.radio-dot.checked {
  border-color: var(--primary);
}

.radio-dot.checked::after {
  content: '';
  position: absolute;
  inset: 2px;
  border-radius: 50%;
  background: var(--primary);
}

.mode-card p {
  font-size: 12px;
  color: var(--text-muted);
  padding-left: 25px;
}
</style>
