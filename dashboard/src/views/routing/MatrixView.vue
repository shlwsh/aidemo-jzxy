<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { matrixApi } from '@/api/routing';
import MatrixCell from '@/components/routing/MatrixCell.vue';
import MatrixImportModal from '@/components/routing/MatrixImportModal.vue';
import { useRoutingStore } from '@/stores/routing';
import type { MatrixOverview } from '@/types/routing';

const store = useRoutingStore();

const overview = ref<MatrixOverview | null>(null);
const loading = ref(false);
const globalThreshold = ref(7);
const windowWarningPct = ref(85);

const importVisible = ref(false);
const addDimVisible = ref(false);
const newDimCode = ref('');
const newDimLabel = ref('');
const newDimDefault = ref(5);

async function loadMatrix(): Promise<void> {
  loading.value = true;
  try {
    const data = await matrixApi.getOverview();
    overview.value = data;
    globalThreshold.value = data.threshold.globalCapabilityThreshold;
    windowWarningPct.value = data.threshold.contextWindowWarningPct;
  } catch (err: unknown) {
    store.pushToast(err instanceof Error ? err.message : '加载能力矩阵失败', 'error');
  } finally {
    loading.value = false;
  }
}

async function handleCellSave(modelName: string, capability: string, score: number): Promise<void> {
  try {
    await matrixApi.updateCell(modelName, capability, score);
    store.pushToast(`已更新 ${modelName} · ${capability} = ${score}`);
    await loadMatrix();
  } catch (err: unknown) {
    store.pushToast(err instanceof Error ? err.message : '更新评分失败', 'error');
  }
}

async function handleSaveThreshold(): Promise<void> {
  try {
    await matrixApi.updateThreshold({
      globalCapabilityThreshold: globalThreshold.value,
      contextWindowWarningPct: windowWarningPct.value,
    });
    store.pushToast('过滤阈值配置已保存并热生效');
    await loadMatrix();
  } catch (err: unknown) {
    store.pushToast(err instanceof Error ? err.message : '保存阈值失败', 'error');
  }
}

async function handleRefreshCache(): Promise<void> {
  try {
    const res = await matrixApi.refreshCache();
    store.pushToast(`缓存已刷新 (v${res.cacheVersion})`);
    await loadMatrix();
  } catch (err: unknown) {
    store.pushToast(err instanceof Error ? err.message : '刷新缓存失败', 'error');
  }
}

async function handleCreateDimension(): Promise<void> {
  if (!newDimCode.value.trim() || !newDimLabel.value.trim()) {
    store.pushToast('请填写维度编码和显示名称', 'error');
    return;
  }
  try {
    await matrixApi.createDimension({
      code: newDimCode.value.trim(),
      label: newDimLabel.value.trim(),
      defaultScore: newDimDefault.value,
    });
    store.pushToast(`已添加自定义能力维度「${newDimLabel.value.trim()}」`);
    addDimVisible.value = false;
    newDimCode.value = '';
    newDimLabel.value = '';
    await loadMatrix();
  } catch (err: unknown) {
    store.pushToast(err instanceof Error ? err.message : '添加维度失败', 'error');
  }
}

async function handleImport(
  entries: { modelName: string; capability: string; score: number }[],
): Promise<void> {
  try {
    const res = await matrixApi.batchImport(entries);
    store.pushToast(`批量导入完成：更新 ${res.imported} 条，跳过 ${res.skipped} 条`);
    importVisible.value = false;
    await loadMatrix();
  } catch (err: unknown) {
    store.pushToast(err instanceof Error ? err.message : '导入失败', 'error');
  }
}

async function handleExport(): Promise<void> {
  try {
    const data = await matrixApi.exportData();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'smart-route-capability-matrix.json';
    a.click();
    URL.revokeObjectURL(url);
    store.pushToast('能力矩阵 JSON 已导出');
  } catch (err: unknown) {
    store.pushToast(err instanceof Error ? err.message : '导出失败', 'error');
  }
}

function formatContextWindow(tokens: number): string {
  return `${Math.round(tokens / 1000)}K`;
}

onMounted(() => {
  void loadMatrix();
});
</script>

<template>
  <section class="page-wrap">
    <div class="page-head">
      <div>
        <h1>能力矩阵管理</h1>
        <p class="subtitle">
          配置模型在各能力维度上的评分（0~10），用于 Stage 2 智能过滤候选模型。点击任意分数即可内联编辑。
        </p>
      </div>
      <div class="head-actions">
        <button type="button" class="btn-secondary" @click="addDimVisible = true">
          + 添加能力维度
        </button>
        <button type="button" class="btn-secondary" @click="importVisible = true">
          批量导入
        </button>
        <button type="button" class="btn-secondary" @click="handleExport">
          导出 JSON
        </button>
        <button
          type="button"
          class="btn-primary"
          data-testid="refresh-cache-btn"
          @click="handleRefreshCache"
        >
          刷新缓存
        </button>
      </div>
    </div>

    <div class="legend-bar">
      <span>评分色标：</span>
      <span><i class="dot dot-hi" />8~10 优秀</span>
      <span><i class="dot dot-mid" />5~7 中等</span>
      <span><i class="dot dot-low" />1~4 较弱</span>
      <span><i class="dot dot-zero" />0 不支持</span>
      <span v-if="overview" class="cache-meta mono">
        缓存版本 v{{ overview.cacheVersion }}
      </span>
    </div>

    <div class="card-panel table-card">
      <table v-if="overview" class="matrix-table">
        <thead>
          <tr>
            <th class="col-model">模型</th>
            <th v-for="dim in overview.dimensions" :key="dim.code">
              <div class="dim-head">
                <span>{{ dim.label }}</span>
                <span class="dim-tag" :class="dim.isBuiltin ? 'tag-builtin' : 'tag-custom'">
                  {{ dim.isBuiltin ? '内置' : '自定义' }}
                </span>
              </div>
            </th>
            <th>质量分</th>
            <th>上下文窗口</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in overview.rows" :key="row.model.modelName">
            <td class="col-model mono">
              <span class="model-name">{{ row.model.modelName }}</span>
              <span class="provider-sub">{{ row.model.providerName }}</span>
            </td>
            <td v-for="dim in overview.dimensions" :key="dim.code">
              <MatrixCell
                :model-name="row.model.modelName"
                :capability="dim.code"
                :score="row.scores[dim.code] ?? 0"
                @save="(s) => handleCellSave(row.model.modelName, dim.code, s)"
              />
            </td>
            <td>
              <div class="quality-wrap">
                <div class="quality-bar">
                  <div
                    class="quality-fill"
                    :class="row.model.qualityScore >= 80 ? 'q-hi' : 'q-mid'"
                    :style="{ width: `${row.model.qualityScore}%` }"
                  />
                </div>
                <span
                  class="mono"
                  :class="row.model.qualityScore >= 80 ? 'txt-hi' : 'txt-mid'"
                >
                  {{ row.model.qualityScore }}
                </span>
              </div>
            </td>
            <td class="mono">{{ formatContextWindow(row.model.contextWindow) }}</td>
          </tr>
        </tbody>
      </table>
      <div v-else class="loading-box">{{ loading ? '正在加载能力矩阵...' : '暂无数据' }}</div>
    </div>

    <div class="card-panel threshold-card">
      <div>
        <h3>过滤阈值配置</h3>
        <div class="threshold-inputs">
          <label>
            全局能力过滤阈值：
            <input
              v-model.number="globalThreshold"
              type="number"
              min="0"
              max="10"
              class="num-input mono"
              data-testid="matrix-threshold-input"
            />
            分
          </label>
          <label>
            上下文窗口占用率警告：
            <input
              v-model.number="windowWarningPct"
              type="number"
              min="50"
              max="100"
              class="num-input mono"
              data-testid="matrix-window-input"
            />
            %
          </label>
        </div>
        <p class="threshold-hint">当模型在某能力维度评分低于阈值时，将被排除出 Stage 2 候选模型池。</p>
      </div>
      <button
        type="button"
        class="btn-primary"
        data-testid="save-threshold-btn"
        @click="handleSaveThreshold"
      >
        保存配置
      </button>
    </div>

    <MatrixImportModal
      :visible="importVisible"
      @close="importVisible = false"
      @import="handleImport"
    />

    <div v-if="addDimVisible" class="modal-backdrop" @click.self="addDimVisible = false">
      <div class="dim-modal" role="dialog" aria-label="添加自定义能力维度">
        <h3>添加自定义能力维度</h3>
        <div class="field-group">
          <label>维度编码（英文小写与下划线）</label>
          <input v-model="newDimCode" class="text-input mono" placeholder="如：medical_domain" />
        </div>
        <div class="field-group">
          <label>显示名称</label>
          <input v-model="newDimLabel" class="text-input" placeholder="如：医疗专业" />
        </div>
        <div class="field-group">
          <label>各模型初始默认分 (0~10)</label>
          <input v-model.number="newDimDefault" type="number" min="0" max="10" class="text-input mono" />
        </div>
        <div class="dim-actions">
          <button type="button" class="btn-secondary" @click="addDimVisible = false">取消</button>
          <button type="button" class="btn-primary" @click="handleCreateDimension">确认添加</button>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.page-wrap {
  max-width: 1360px;
  margin: 0 auto;
}

.page-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  margin-bottom: 16px;
  gap: 16px;
}

.page-head h1 {
  font-size: 24px;
  color: #fff;
  margin-bottom: 6px;
}

.subtitle {
  font-size: 13px;
  color: var(--text-muted);
}

.head-actions {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}

.legend-bar {
  display: flex;
  align-items: center;
  gap: 18px;
  font-size: 12.5px;
  color: var(--text-muted);
  margin-bottom: 14px;
}

.cache-meta {
  margin-left: auto;
  font-size: 11.5px;
  color: var(--text-dim);
}

.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  display: inline-block;
  margin-right: 6px;
}

.dot-hi { background: var(--green); }
.dot-mid { background: var(--amber); }
.dot-low { background: var(--red); }
.dot-zero { background: var(--text-dim); }

.table-card {
  overflow-x: auto;
  margin-bottom: 18px;
}

.matrix-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.matrix-table th {
  padding: 12px 10px;
  background: #1b1e2b;
  border-bottom: 1px solid var(--border);
  text-align: center;
  color: #cbd5e1;
  font-weight: 500;
}

.matrix-table td {
  padding: 13px 10px;
  border-bottom: 1px solid #222636;
  text-align: center;
}

.col-model {
  text-align: left !important;
  padding-left: 18px !important;
  min-width: 210px;
}

.model-name {
  display: block;
  color: #fff;
  font-weight: 600;
}

.provider-sub {
  font-size: 11px;
  color: var(--text-dim);
  font-family: sans-serif;
}

.dim-head {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}

.dim-tag {
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 4px;
}

.tag-builtin {
  background: rgba(16, 185, 129, 0.16);
  color: var(--green);
}

.tag-custom {
  background: rgba(245, 158, 11, 0.16);
  color: var(--amber);
}

.quality-wrap {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.quality-bar {
  width: 48px;
  height: 6px;
  background: #252a3d;
  border-radius: 3px;
  overflow: hidden;
}

.quality-fill {
  height: 100%;
}

.q-hi { background: var(--green); }
.q-mid { background: var(--amber); }
.txt-hi { color: var(--green); font-weight: 600; }
.txt-mid { color: var(--amber); font-weight: 600; }

.loading-box {
  padding: 36px;
  text-align: center;
  color: var(--text-muted);
}

.threshold-card {
  padding: 20px 24px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
}

.threshold-card h3 {
  font-size: 15.5px;
  color: #fff;
  margin-bottom: 10px;
}

.threshold-inputs {
  display: flex;
  gap: 28px;
  align-items: center;
  font-size: 13.5px;
  color: #cbd5e1;
}

.num-input {
  width: 68px;
  background: var(--bg-input);
  border: 1px solid var(--border-strong);
  color: #fff;
  padding: 6px 10px;
  border-radius: 6px;
  text-align: center;
  margin: 0 6px;
}

.threshold-hint {
  font-size: 12px;
  color: var(--text-dim);
  margin-top: 10px;
}

.modal-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(6, 8, 14, 0.72);
  display: grid;
  place-items: center;
  z-index: 160;
}

.dim-modal {
  width: 430px;
  max-width: 92vw;
  background: var(--bg-card);
  border: 1px solid var(--border-strong);
  border-radius: 12px;
  padding: 20px 22px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.dim-modal h3 {
  font-size: 16px;
  color: #fff;
}

.field-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12.5px;
  color: #cbd5e1;
}

.text-input {
  background: var(--bg-input);
  border: 1px solid var(--border-strong);
  color: #fff;
  padding: 8px 10px;
  border-radius: 8px;
}

.dim-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 4px;
}
</style>
