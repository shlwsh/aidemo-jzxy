<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import {
  modelsApi,
  type CreateModelPayload,
  type ProbeResult,
  type RustHealthInfo,
} from '@/api/routing/models';
import { useRoutingStore } from '@/stores/routing';
import type { RoutingModel } from '@/types/routing';

const store = useRoutingStore();
const loading = ref(false);
const probingAll = ref(false);
const syncing = ref(false);
const probingModel = ref<string | null>(null);
const filterMode = ref<'all' | 'live' | 'demo'>('all');
const rustHealth = ref<RustHealthInfo | null>(null);
const probeResults = ref<Record<string, ProbeResult>>({});

const showModal = ref(false);
const isEditMode = ref(false);
const saving = ref(false);

const form = reactive<CreateModelPayload>({
  modelName: '',
  upstreamModel: '',
  providerCode: '',
  providerName: '',
  displayName: '',
  contextWindow: 128000,
  qualityScore: 88,
  avgLatencyMs: 500,
  inputPricePer1k: 0.0005,
  outputPricePer1k: 0.001,
  baseUrl: '',
  apiKey: '',
  protocol: 'openai_compatible',
  fallbackBaseUrl: '',
  fallbackUpstreamModel: '',
  fallbackApiKey: '',
  noProxy: false,
  supportsVision: false,
  supportsStream: true,
  timeoutMs: 60000,
  maxRetries: 2,
  rpmLimit: 120,
  isActive: true,
  isHealthy: true,
});

const liveModels = computed(() => store.models.filter((m) => m.isLiveConfigured));
const healthyLiveCount = computed(
  () => liveModels.value.filter((m) => m.isActive && m.isHealthy).length,
);
const visionCount = computed(() => store.models.filter((m) => m.supportsVision).length);

const filteredModels = computed(() => {
  if (filterMode.value === 'live') return store.models.filter((m) => m.isLiveConfigured);
  if (filterMode.value === 'demo') return store.models.filter((m) => !m.isLiveConfigured);
  return store.models;
});

async function refreshAll(): Promise<void> {
  loading.value = true;
  try {
    const [list, health] = await Promise.all([modelsApi.list(), modelsApi.rustHealth()]);
    store.models = list;
    rustHealth.value = health;
  } catch (err) {
    store.pushToast(err instanceof Error ? err.message : '加载模型列表失败', 'error');
  } finally {
    loading.value = false;
  }
}

function openCreateModal(): void {
  isEditMode.value = false;
  Object.assign(form, {
    modelName: '',
    upstreamModel: '',
    providerCode: 'custom_openai',
    providerName: 'OpenAI Compatible',
    displayName: '',
    contextWindow: 128000,
    qualityScore: 88,
    avgLatencyMs: 500,
    inputPricePer1k: 0.0005,
    outputPricePer1k: 0.001,
    baseUrl: 'https://',
    apiKey: '',
    protocol: 'openai_compatible',
    fallbackBaseUrl: '',
    fallbackUpstreamModel: '',
    fallbackApiKey: '',
    noProxy: false,
    supportsVision: false,
    supportsStream: true,
    timeoutMs: 60000,
    maxRetries: 2,
    rpmLimit: 120,
    isActive: true,
    isHealthy: true,
  });
  showModal.value = true;
}

function openEditModal(m: RoutingModel): void {
  isEditMode.value = true;
  Object.assign(form, {
    modelName: m.modelName,
    upstreamModel: m.upstreamModel ?? m.modelName,
    providerCode: m.providerCode,
    providerName: m.providerName,
    displayName: m.displayName,
    contextWindow: m.contextWindow,
    qualityScore: m.qualityScore,
    avgLatencyMs: m.avgLatencyMs,
    inputPricePer1k: m.inputPricePer1k,
    outputPricePer1k: m.outputPricePer1k,
    baseUrl: m.baseUrl ?? '',
    apiKey: '',
    protocol: m.protocol ?? 'openai_compatible',
    fallbackBaseUrl: m.fallbackBaseUrl ?? '',
    fallbackUpstreamModel: m.fallbackUpstreamModel ?? '',
    fallbackApiKey: '',
    noProxy: Boolean(m.noProxy),
    supportsVision: Boolean(m.supportsVision),
    supportsStream: m.supportsStream !== false,
    timeoutMs: m.timeoutMs ?? 60000,
    maxRetries: m.maxRetries ?? 2,
    rpmLimit: m.rpmLimit ?? 120,
    isActive: m.isActive,
    isHealthy: m.isHealthy,
  });
  showModal.value = true;
}

async function submitForm(): Promise<void> {
  if (!form.modelName.trim() || !form.providerCode.trim()) {
    store.pushToast('模型标识与供应商编码不能为空', 'error');
    return;
  }
  saving.value = true;
  try {
    const payload: CreateModelPayload = {
      ...form,
      modelName: form.modelName.trim(),
      upstreamModel: form.upstreamModel?.trim() || form.modelName.trim(),
      displayName: form.displayName.trim() || form.modelName.trim(),
      baseUrl: form.baseUrl?.trim() || undefined,
      apiKey: form.apiKey?.trim() || undefined,
      fallbackBaseUrl: form.fallbackBaseUrl?.trim() || undefined,
      fallbackUpstreamModel: form.fallbackUpstreamModel?.trim() || undefined,
      fallbackApiKey: form.fallbackApiKey?.trim() || undefined,
    };
    if (isEditMode.value) {
      await modelsApi.update(payload);
      store.pushToast(`已更新模型 ${payload.modelName}`);
    } else {
      await modelsApi.create(payload);
      store.pushToast(`已新增模型 ${payload.modelName}`);
    }
    showModal.value = false;
    await refreshAll();
  } catch (err) {
    store.pushToast(err instanceof Error ? err.message : '保存模型失败', 'error');
  } finally {
    saving.value = false;
  }
}

async function handleToggleActive(m: RoutingModel): Promise<void> {
  try {
    await modelsApi.toggle(m.modelName, !m.isActive);
    store.pushToast(`${m.modelName} 已${!m.isActive ? '启用' : '停用'}`);
    await refreshAll();
  } catch (err) {
    store.pushToast(err instanceof Error ? err.message : '切换状态失败', 'error');
  }
}

async function handleToggleHealth(m: RoutingModel): Promise<void> {
  try {
    await modelsApi.setHealth(m.modelName, !m.isHealthy);
    store.pushToast(`${m.modelName} 已标记为${!m.isHealthy ? '健康' : '熔断/不健康'}`);
    await refreshAll();
  } catch (err) {
    store.pushToast(err instanceof Error ? err.message : '切换健康状态失败', 'error');
  }
}

async function handleProbe(m: RoutingModel): Promise<void> {
  probingModel.value = m.modelName;
  try {
    const res = await modelsApi.probe(m.modelName);
    probeResults.value[m.modelName] = res;
    if (res.healthy) {
      store.pushToast(
        `${m.modelName} 探活成功 (${res.latencyMs}ms${res.usedFallbackEndpoint ? ' · 备端点' : ''})`,
      );
    } else {
      store.pushToast(`${m.modelName} 探活失败: ${res.error ?? '未知错误'}`, 'error');
    }
    await refreshAll();
  } catch (err) {
    store.pushToast(err instanceof Error ? err.message : '探活请求失败', 'error');
  } finally {
    probingModel.value = null;
  }
}

async function handleProbeAll(): Promise<void> {
  probingAll.value = true;
  try {
    const results = await modelsApi.probeAll();
    for (const r of results) {
      probeResults.value[r.modelName] = r;
    }
    const okCount = results.filter((r) => r.healthy).length;
    store.pushToast(`Rust 全量探活完成：${okCount}/${results.length} 个实接模型在线`);
    await refreshAll();
  } catch (err) {
    store.pushToast(err instanceof Error ? err.message : '全量探活失败', 'error');
  } finally {
    probingAll.value = false;
  }
}

async function handleSyncEnv(): Promise<void> {
  syncing.value = true;
  try {
    const res = await modelsApi.syncEnv();
    store.models = res.models;
    store.pushToast(`已从 .env 与 Qwen4 技能同步 ${res.syncedModels.length} 个模型`);
    await refreshAll();
  } catch (err) {
    store.pushToast(err instanceof Error ? err.message : '同步 .env 模型失败', 'error');
  } finally {
    syncing.value = false;
  }
}

async function handleDelete(m: RoutingModel): Promise<void> {
  if (!window.confirm(`确认删除模型 ${m.modelName} 吗？`)) return;
  try {
    await modelsApi.remove(m.modelName);
    store.pushToast(`已删除模型 ${m.modelName}`);
    await refreshAll();
  } catch (err) {
    store.pushToast(err instanceof Error ? err.message : '删除模型失败', 'error');
  }
}

onMounted(() => {
  void refreshAll();
});
</script>

<template>
  <div class="models-page">
    <div class="page-head">
      <div>
        <h1 class="page-title">大模型接入与生命周期管理（Rust 引擎）</h1>
        <p class="page-sub">
          由 Rust LLM 网关统一承载模型 CRUD、脱敏密钥管理、局域网免代理直连、RPM 限流、自动熔断与健康巡检。
        </p>
      </div>
      <div class="head-actions">
        <button type="button" class="btn-secondary" :disabled="syncing" @click="handleSyncEnv">
          {{ syncing ? '同步中...' : '同步 .env / Qwen4' }}
        </button>
        <button type="button" class="btn-secondary" :disabled="probingAll" @click="handleProbeAll">
          {{ probingAll ? '探活中...' : '全量健康探活' }}
        </button>
        <button type="button" class="btn-primary" @click="openCreateModal">
          + 新增模型
        </button>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card card-panel">
        <div class="kpi-label">Rust 引擎状态</div>
        <div class="kpi-val">
          <span class="dot" :class="rustHealth?.status === 'ok' ? 'dot-ok' : 'dot-err'" />
          {{ rustHealth?.status === 'ok' ? '在线 (Rust 引擎)' : '离线' }}
        </div>
      </div>
      <div class="kpi-card card-panel">
        <div class="kpi-label">真实已接入模型</div>
        <div class="kpi-val">{{ liveModels.length }} <span class="kpi-unit">/ {{ store.models.length }} 总计</span></div>
      </div>
      <div class="kpi-card card-panel">
        <div class="kpi-label">健康可用（实接）</div>
        <div class="kpi-val ok-text">{{ healthyLiveCount }}</div>
      </div>
      <div class="kpi-card card-panel">
        <div class="kpi-label">支持多模态视觉</div>
        <div class="kpi-val purple-text">{{ visionCount }}</div>
      </div>
    </div>

    <div class="toolbar">
      <div class="filter-pills">
        <button
          type="button"
          class="pill"
          :class="{ active: filterMode === 'all' }"
          @click="filterMode = 'all'"
        >
          全部 ({{ store.models.length }})
        </button>
        <button
          type="button"
          class="pill"
          :class="{ active: filterMode === 'live' }"
          @click="filterMode = 'live'"
        >
          真实已接入 ({{ liveModels.length }})
        </button>
        <button
          type="button"
          class="pill"
          :class="{ active: filterMode === 'demo' }"
          @click="filterMode = 'demo'"
        >
          仅演示元数据 ({{ store.models.length - liveModels.length }})
        </button>
      </div>
      <button type="button" class="btn-secondary" :disabled="loading" @click="refreshAll">
        {{ loading ? '刷新中...' : '刷新状态' }}
      </button>
    </div>

    <div class="model-grid">
      <div
        v-for="m in filteredModels"
        :key="m.modelName"
        class="model-card card-panel"
        :class="{ 'card-live': m.isLiveConfigured, 'card-inactive': !m.isActive }"
      >
        <div class="card-top">
          <div>
            <div class="model-name-row">
              <span class="dot" :class="m.isHealthy && m.isActive ? 'dot-ok' : 'dot-err'" />
              <span class="model-title">{{ m.displayName }}</span>
            </div>
            <div class="model-id mono">{{ m.modelName }}</div>
          </div>
          <div class="badges">
            <span v-if="m.isLiveConfigured" class="badge badge-live">真实接入</span>
            <span v-else class="badge badge-demo">演示</span>
            <span v-if="m.supportsVision" class="badge badge-vision">多模态视觉</span>
            <span v-if="m.noProxy" class="badge badge-lan">LAN 免代理</span>
          </div>
        </div>

        <div class="meta-grid">
          <div class="meta-item">
            <span class="meta-k">供应商</span>
            <span class="meta-v">{{ m.providerName }} ({{ m.providerCode }})</span>
          </div>
          <div class="meta-item">
            <span class="meta-k">熔断状态</span>
            <span
              class="meta-v mono"
              :class="m.circuitState === 'open' ? 'err-text' : m.circuitState === 'half_open' ? 'warn-text' : 'ok-text'"
            >
              {{ m.circuitState ?? 'closed' }} (fail={{ m.consecutiveFailures ?? 0 }})
            </span>
          </div>
          <div class="meta-item">
            <span class="meta-k">平均延迟 / 限流</span>
            <span class="meta-v mono">{{ m.avgLatencyMs }}ms · {{ m.rpmLimit ?? 120 }} RPM</span>
          </div>
          <div class="meta-item">
            <span class="meta-k">上下文 / 质量分</span>
            <span class="meta-v mono">{{ Math.round(m.contextWindow / 1000) }}K · Q{{ m.qualityScore }}</span>
          </div>
          <div class="meta-item full-row">
            <span class="meta-k">上游地址</span>
            <span class="meta-v mono truncate">{{ m.baseUrl || '未配置（路由模拟）' }}</span>
          </div>
          <div v-if="m.fallbackBaseUrl" class="meta-item full-row">
            <span class="meta-k">备容灾端点</span>
            <span class="meta-v mono truncate">{{ m.fallbackBaseUrl }} ({{ m.fallbackUpstreamModel }})</span>
          </div>
          <div class="meta-item full-row">
            <span class="meta-k">API Key (脱敏)</span>
            <span class="meta-v mono">{{ m.apiKeyMasked || '未设置' }}</span>
          </div>
        </div>

        <div v-if="m.lastError" class="err-banner">
          最近异常：{{ m.lastError }}
        </div>
        <div v-else-if="probeResults[m.modelName]?.healthy" class="ok-banner">
          探活正常：{{ probeResults[m.modelName]?.latencyMs }}ms ·
          {{ probeResults[m.modelName]?.endpointTested }}
        </div>

        <div class="card-actions">
          <button
            v-if="m.isLiveConfigured"
            type="button"
            class="btn-sm btn-probe"
            :disabled="probingModel === m.modelName"
            @click="handleProbe(m)"
          >
            {{ probingModel === m.modelName ? '探活中...' : '实时探活' }}
          </button>
          <button type="button" class="btn-sm" @click="openEditModal(m)">编辑配置</button>
          <button type="button" class="btn-sm" @click="handleToggleActive(m)">
            {{ m.isActive ? '停用' : '启用' }}
          </button>
          <button type="button" class="btn-sm" @click="handleToggleHealth(m)">
            {{ m.isHealthy ? '模拟故障' : '恢复健康' }}
          </button>
          <button type="button" class="btn-sm btn-sm-danger" @click="handleDelete(m)">删除</button>
        </div>
      </div>
    </div>

    <!-- Create / Edit Modal -->
    <div v-if="showModal" class="modal-mask" @click.self="showModal = false">
      <div class="modal-box card-panel">
        <div class="modal-head">
          <h2>{{ isEditMode ? `编辑模型：${form.modelName}` : '新增大模型接入配置' }}</h2>
          <button type="button" class="close-x" @click="showModal = false">×</button>
        </div>

        <div class="form-grid">
          <label class="field">
            <span>模型标识 (modelName) *</span>
            <input v-model="form.modelName" :disabled="isEditMode" placeholder="如 qwen4-35b-a3b-mtp" />
          </label>
          <label class="field">
            <span>上游模型名 (upstreamModel)</span>
            <input v-model="form.upstreamModel" placeholder="默认同 modelName" />
          </label>
          <label class="field">
            <span>供应商编码 (providerCode) *</span>
            <input v-model="form.providerCode" placeholder="如 atlas_qwen4 / deepseek_official" />
          </label>
          <label class="field">
            <span>供应商名称</span>
            <input v-model="form.providerName" placeholder="如 Atlas Qwen4 (LAN)" />
          </label>
          <label class="field full">
            <span>展示名称 (displayName)</span>
            <input v-model="form.displayName" placeholder="如 Qwen4 35B Vision" />
          </label>
          <label class="field full">
            <span>上游 Base URL (OpenAI 兼容 /v1)</span>
            <input v-model="form.baseUrl" placeholder="http://172.19.50.70:11435/v1" />
          </label>
          <label class="field full">
            <span>API Key {{ isEditMode ? '（留空则保留原密钥）' : '' }}</span>
            <input v-model="form.apiKey" type="password" placeholder="输入新密钥或留空" />
          </label>
          <label class="field">
            <span>备容灾端点 URL（可选）</span>
            <input v-model="form.fallbackBaseUrl" placeholder="如 Ollama 备用端点" />
          </label>
          <label class="field">
            <span>备容灾模型名（可选）</span>
            <input v-model="form.fallbackUpstreamModel" placeholder="如 qwen4:35b-a3b-q4_K_M" />
          </label>
          <label class="field">
            <span>上下文窗口 (tokens)</span>
            <input v-model.number="form.contextWindow" type="number" />
          </label>
          <label class="field">
            <span>质量评分 (0-100)</span>
            <input v-model.number="form.qualityScore" type="number" min="0" max="100" />
          </label>
          <label class="field">
            <span>RPM 限流 (/min)</span>
            <input v-model.number="form.rpmLimit" type="number" min="1" />
          </label>
          <label class="field">
            <span>超时时间 (ms)</span>
            <input v-model.number="form.timeoutMs" type="number" min="1000" />
          </label>
          <label class="field">
            <span>输入单价 ($/1K)</span>
            <input v-model.number="form.inputPricePer1k" type="number" step="0.0001" />
          </label>
          <label class="field">
            <span>输出单价 ($/1K)</span>
            <input v-model.number="form.outputPricePer1k" type="number" step="0.0001" />
          </label>

          <div class="checkbox-row full">
            <label><input v-model="form.supportsVision" type="checkbox" /> 支持多模态视觉 (Vision)</label>
            <label><input v-model="form.supportsStream" type="checkbox" /> 支持流式输出 (SSE)</label>
            <label><input v-model="form.noProxy" type="checkbox" /> 局域网免代理直连 (no_proxy)</label>
            <label><input v-model="form.isActive" type="checkbox" /> 启用模型</label>
          </div>
        </div>

        <div class="modal-foot">
          <button type="button" class="btn-secondary" @click="showModal = false">取消</button>
          <button type="button" class="btn-primary" :disabled="saving" @click="submitForm">
            {{ saving ? '保存中...' : '保存配置' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.models-page {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.page-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 16px;
  flex-wrap: wrap;
}

.page-title {
  font-size: 20px;
  font-weight: 700;
  color: #fff;
}

.page-sub {
  color: var(--text-muted);
  font-size: 13px;
  margin-top: 6px;
}

.head-actions {
  display: flex;
  gap: 10px;
}

.kpi-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(160px, 1fr));
  gap: 14px;
}

.kpi-card {
  padding: 16px 18px;
}

.kpi-label {
  font-size: 12px;
  color: var(--text-muted);
}

.kpi-val {
  margin-top: 8px;
  font-size: 22px;
  font-weight: 700;
  display: flex;
  align-items: center;
  gap: 8px;
}

.kpi-unit {
  font-size: 13px;
  font-weight: 400;
  color: var(--text-muted);
}

.ok-text { color: var(--green); }
.err-text { color: var(--red); }
.warn-text { color: var(--amber); }
.purple-text { color: var(--purple); }

.dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  display: inline-block;
  flex-shrink: 0;
}

.dot-ok { background: var(--green); box-shadow: 0 0 8px rgba(52, 211, 153, 0.7); }
.dot-err { background: var(--red); box-shadow: 0 0 8px rgba(248, 113, 113, 0.7); }

.toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
}

.filter-pills {
  display: flex;
  gap: 8px;
}

.pill {
  background: var(--bg-elevated);
  border: 1px solid var(--border);
  color: var(--text-muted);
  padding: 6px 14px;
  border-radius: 999px;
  font-size: 12.5px;
  cursor: pointer;
}

.pill.active {
  background: var(--primary-soft);
  color: #a5b4fc;
  border-color: var(--primary);
}

.model-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(390px, 1fr));
  gap: 16px;
}

.model-card {
  padding: 18px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.card-live {
  border-color: rgba(99, 102, 241, 0.45);
}

.card-inactive {
  opacity: 0.68;
}

.card-top {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 10px;
}

.model-name-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.model-title {
  font-size: 15px;
  font-weight: 600;
  color: #fff;
}

.model-id {
  font-size: 12px;
  color: var(--text-muted);
  margin-top: 3px;
}

.badges {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  justify-content: flex-end;
}

.badge {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid transparent;
}

.badge-live { background: rgba(52, 211, 153, 0.14); color: var(--green); border-color: rgba(52, 211, 153, 0.35); }
.badge-demo { background: rgba(148, 163, 184, 0.12); color: var(--text-muted); border-color: var(--border); }
.badge-vision { background: rgba(167, 139, 250, 0.16); color: var(--purple); border-color: rgba(167, 139, 250, 0.35); }
.badge-lan { background: rgba(34, 211, 238, 0.14); color: #22d3ee; border-color: rgba(34, 211, 238, 0.35); }

.meta-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px 12px;
  font-size: 12.5px;
}

.meta-item {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.meta-item.full-row {
  grid-column: span 2;
}

.meta-k {
  color: var(--text-dim);
  font-size: 11px;
}

.meta-v {
  color: var(--text-main);
}

.truncate {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.err-banner {
  background: rgba(248, 113, 113, 0.12);
  border: 1px solid rgba(248, 113, 113, 0.3);
  color: var(--red);
  padding: 7px 10px;
  border-radius: 8px;
  font-size: 12px;
}

.ok-banner {
  background: rgba(52, 211, 153, 0.1);
  border: 1px solid rgba(52, 211, 153, 0.3);
  color: var(--green);
  padding: 7px 10px;
  border-radius: 8px;
  font-size: 12px;
}

.card-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--border);
}

.btn-sm {
  background: var(--bg-elevated);
  border: 1px solid var(--border-strong);
  color: var(--text-main);
  padding: 5px 10px;
  border-radius: 6px;
  font-size: 12px;
  cursor: pointer;
}

.btn-sm:hover:not(:disabled) {
  border-color: var(--primary);
}

.btn-probe {
  background: var(--primary-soft);
  border-color: rgba(99, 102, 241, 0.45);
  color: #a5b4fc;
}

.btn-sm-danger {
  color: var(--red);
  border-color: rgba(248, 113, 113, 0.3);
}

.modal-mask {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.65);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 150;
  padding: 20px;
}

.modal-box {
  width: 680px;
  max-width: 100%;
  max-height: 90vh;
  overflow-y: auto;
  padding: 22px 24px;
}

.modal-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16px;
}

.modal-head h2 {
  font-size: 17px;
  color: #fff;
}

.close-x {
  background: none;
  border: none;
  color: var(--text-muted);
  font-size: 22px;
  cursor: pointer;
}

.form-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px 14px;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-size: 12.5px;
  color: var(--text-muted);
}

.field.full {
  grid-column: span 2;
}

.field input {
  background: var(--bg-input);
  border: 1px solid var(--border-strong);
  color: var(--text-main);
  padding: 8px 10px;
  border-radius: 8px;
  font-size: 13px;
}

.checkbox-row {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  font-size: 12.5px;
  color: var(--text-main);
  padding-top: 6px;
}

.checkbox-row.full {
  grid-column: span 2;
}

.modal-foot {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 18px;
}
</style>
