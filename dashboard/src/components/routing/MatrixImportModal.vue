<script setup lang="ts">
import { ref, watch } from 'vue';

const props = defineProps<{
  visible: boolean;
}>();

const emit = defineEmits<{
  close: [];
  import: [entries: { modelName: string; capability: string; score: number }[]];
}>();

const sampleJson = JSON.stringify(
  [
    { modelName: 'deepseek-v3', capability: 'coding', score: 10 },
    { modelName: 'gpt-4o', capability: 'chinese_optimization', score: 8 },
  ],
  null,
  2,
);

const rawText = ref(sampleJson);
const errorMsg = ref('');

watch(
  () => props.visible,
  (v) => {
    if (v) {
      errorMsg.value = '';
    }
  },
);

function handleImport(): void {
  errorMsg.value = '';
  try {
    const parsed = JSON.parse(rawText.value) as unknown;
    const list = Array.isArray(parsed)
      ? parsed
      : (parsed as { entries?: unknown }).entries;
    if (!Array.isArray(list) || list.length === 0) {
      errorMsg.value = '请提供非空的 JSON 数组（每项包含 modelName、capability、score）';
      return;
    }
    const entries: { modelName: string; capability: string; score: number }[] = [];
    for (const item of list) {
      const rec = item as Record<string, unknown>;
      const score = Number(rec.score);
      if (
        typeof rec.modelName !== 'string' ||
        typeof rec.capability !== 'string' ||
        Number.isNaN(score) ||
        score < 0 ||
        score > 10
      ) {
        errorMsg.value = '存在不合法条目，score 必须为 0~10 整数';
        return;
      }
      entries.push({
        modelName: rec.modelName,
        capability: rec.capability,
        score: Math.round(score),
      });
    }
    emit('import', entries);
  } catch {
    errorMsg.value = 'JSON 解析失败，请检查语法';
  }
}
</script>

<template>
  <div v-if="visible" class="modal-backdrop" @click.self="emit('close')">
    <div class="modal-box" role="dialog" aria-label="批量导入能力矩阵">
      <div class="modal-head">
        <h3>批量导入能力矩阵 (JSON)</h3>
        <button type="button" class="close-btn" @click="emit('close')">✕</button>
      </div>
      <div class="modal-body">
        <p class="tip">支持标准 JSON 数组或导出的 Matrix JSON 对象，导入后立即刷新内存缓存。</p>
        <div v-if="errorMsg" class="err">{{ errorMsg }}</div>
        <textarea v-model="rawText" class="area mono" rows="10" />
      </div>
      <div class="modal-foot">
        <button type="button" class="btn-secondary" @click="emit('close')">取消</button>
        <button type="button" class="btn-primary" @click="handleImport">确认导入</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.modal-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(6, 8, 14, 0.72);
  display: grid;
  place-items: center;
  z-index: 150;
}
.modal-box {
  width: 560px;
  max-width: 92vw;
  background: var(--bg-card);
  border: 1px solid var(--border-strong);
  border-radius: 14px;
  overflow: hidden;
}
.modal-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 15px 20px;
  border-bottom: 1px solid var(--border);
}
.modal-head h3 {
  font-size: 15.5px;
  color: #fff;
}
.close-btn {
  background: transparent;
  border: none;
  color: var(--text-muted);
  cursor: pointer;
}
.modal-body {
  padding: 16px 20px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.tip {
  font-size: 12.5px;
  color: var(--text-muted);
}
.err {
  color: var(--red);
  font-size: 12.5px;
}
.area {
  width: 100%;
  background: var(--bg-input);
  border: 1px solid var(--border-strong);
  color: #cbd5e1;
  border-radius: 8px;
  padding: 10px;
  font-size: 12px;
}
.modal-foot {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  padding: 14px 20px;
  border-top: 1px solid var(--border);
}
</style>
