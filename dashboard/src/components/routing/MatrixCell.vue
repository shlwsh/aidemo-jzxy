<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';

const props = defineProps<{
  modelName: string;
  capability: string;
  score: number;
}>();

const emit = defineEmits<{
  save: [score: number];
}>();

const editing = ref(false);
const draft = ref(props.score);
const inputRef = ref<HTMLInputElement | null>(null);

const scoreClass = computed(() => {
  if (props.score >= 8) return 'score-high';
  if (props.score >= 5) return 'score-mid';
  if (props.score >= 1) return 'score-low';
  return 'score-zero';
});

function startEdit(): void {
  draft.value = props.score;
  editing.value = true;
  void nextTick(() => {
    inputRef.value?.focus();
    inputRef.value?.select();
  });
}

function commit(): void {
  if (!editing.value) return;
  editing.value = false;
  const clamped = Math.max(0, Math.min(10, Math.round(Number(draft.value))));
  if (!Number.isNaN(clamped) && clamped !== props.score) {
    emit('save', clamped);
  }
}
</script>

<template>
  <div class="cell-wrap">
    <input
      v-if="editing"
      ref="inputRef"
      v-model.number="draft"
      type="number"
      min="0"
      max="10"
      class="cell-input mono"
      @blur="commit"
      @keydown.enter="commit"
      @keydown.esc="editing = false"
    />
    <button
      v-else
      type="button"
      class="cell-btn mono"
      :class="scoreClass"
      :data-testid="`matrix-cell-${modelName}-${capability}`"
      title="点击修改评分 (0~10)"
      @click="startEdit"
    >
      {{ score }}
    </button>
  </div>
</template>

<style scoped>
.cell-wrap {
  display: inline-flex;
  justify-content: center;
  align-items: center;
}

.cell-btn {
  width: 38px;
  height: 30px;
  border-radius: 6px;
  border: 1px solid transparent;
  background: transparent;
  font-size: 13.5px;
  font-weight: 700;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease;
}

.cell-btn:hover {
  background: #232738;
  border-color: var(--border-strong);
}

.score-high {
  color: var(--green);
}

.score-mid {
  color: var(--amber);
}

.score-low {
  color: var(--red);
}

.score-zero {
  color: var(--text-dim);
  font-weight: 500;
}

.cell-input {
  width: 48px;
  height: 30px;
  background: var(--bg-input);
  border: 1px solid var(--primary);
  color: #fff;
  text-align: center;
  border-radius: 6px;
  font-size: 13px;
}
</style>
