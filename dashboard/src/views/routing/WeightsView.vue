<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { systemApi, weightsApi } from '@/api/routing';
import WeightSliders, { type WeightDraft } from '@/components/routing/WeightSliders.vue';
import { useRoutingStore } from '@/stores/routing';
import type {
  FallbackPolicyConfig,
  FallbackResult,
  FeatureFlagConfig,
  RuleScope,
} from '@/types/routing';

const store = useRoutingStore();

const scope = ref<RuleScope>('global');
const scopeTeamId = ref('VIP客户部');
const scopeUserId = ref('user-1001');

const draft = ref<WeightDraft>({
  speedWeight: 30,
  costWeight: 40,
  qualityWeight: 20,
  preferenceWeight: 8,
  windowPenalty: 2,
  mode: 'weighted_roulette',
});

const fallbackPolicy = ref<FallbackPolicyConfig | null>(null);
const featureFlag = ref<FeatureFlagConfig | null>(null);

const testPrimaryModel = ref('claude-sonnet-4-20250514');
const testFailedModels = ref<string[]>([]);
const testFailedProviders = ref<string[]>([]);
const fallbackTestResult = ref<FallbackResult | null>(null);

const weightSum = computed(
  () =>
    draft.value.speedWeight +
    draft.value.costWeight +
    draft.value.qualityWeight +
    draft.value.preferenceWeight +
    draft.value.windowPenalty,
);

const scopeHeading = computed(() => {
  if (scope.value === 'team') return `团队级权重 (${scopeTeamId.value || '未填'})`;
  if (scope.value === 'user') return `用户级权重 (${scopeUserId.value || '未填'})`;
  return '全局默认权重';
});

async function loadWeights(): Promise<void> {
  try {
    const res = await weightsApi.get(
      scope.value,
      scope.value === 'team' ? scopeTeamId.value : undefined,
      scope.value === 'user' ? scopeUserId.value : undefined,
    );
    draft.value = {
      speedWeight: res.active.speedWeight,
      costWeight: res.active.costWeight,
      qualityWeight: res.active.qualityWeight,
      preferenceWeight: res.active.preferenceWeight,
      windowPenalty: res.active.windowPenalty,
      mode: res.active.mode,
    };
  } catch (err: unknown) {
    store.pushToast(err instanceof Error ? err.message : '加载权重配置失败', 'error');
  }
}

async function handleSaveWeights(): Promise<void> {
  if (weightSum.value !== 100) {
    store.pushToast('权重总和必须等于 100', 'error');
    return;
  }
  try {
    await weightsApi.save({
      scope: scope.value,
      teamId: scope.value === 'team' ? scopeTeamId.value.trim() : null,
      userId: scope.value === 'user' ? scopeUserId.value.trim() : null,
      ...draft.value,
    });
    store.pushToast('评分权重配置已保存并热生效');
  } catch (err: unknown) {
    store.pushToast(err instanceof Error ? err.message : '保存失败', 'error');
  }
}

async function handleResetWeights(): Promise<void> {
  try {
    const res = await weightsApi.reset(
      scope.value,
      scope.value === 'team' ? scopeTeamId.value : undefined,
      scope.value === 'user' ? scopeUserId.value : undefined,
    );
    draft.value = {
      speedWeight: res.speedWeight,
      costWeight: res.costWeight,
      qualityWeight: res.qualityWeight,
      preferenceWeight: res.preferenceWeight,
      windowPenalty: res.windowPenalty,
      mode: res.mode,
    };
    store.pushToast('权重已重置为默认配置');
  } catch (err: unknown) {
    store.pushToast(err instanceof Error ? err.message : '重置失败', 'error');
  }
}

async function loadFallbackAndFlags(): Promise<void> {
  const [fb, ff] = await Promise.all([systemApi.getFallback(), systemApi.getFeatureFlag()]);
  fallbackPolicy.value = fb;
  featureFlag.value = ff;
}

async function handleSaveFallback(): Promise<void> {
  if (!fallbackPolicy.value) return;
  try {
    fallbackPolicy.value = await systemApi.saveFallback(fallbackPolicy.value);
    store.pushToast('三层 Fallback 策略已保存并热生效');
  } catch (err: unknown) {
    store.pushToast(err instanceof Error ? err.message : '保存 Fallback 失败', 'error');
  }
}

async function handleTestFallback(): Promise<void> {
  try {
    fallbackTestResult.value = await systemApi.testFallback({
      primaryModel: testPrimaryModel.value,
      simulatedFailedModels: testFailedModels.value,
      simulatedFailedProviders: testFailedProviders.value,
    });
    store.pushToast(
      `容灾演练完成：Tier ${fallbackTestResult.value.tier} → ${fallbackTestResult.value.selectedModel}`,
      'info',
    );
  } catch (err: unknown) {
    store.pushToast(err instanceof Error ? err.message : 'Fallback 演练失败', 'error');
  }
}

async function handleSaveFeatureFlag(): Promise<void> {
  if (!featureFlag.value) return;
  try {
    featureFlag.value = await systemApi.saveFeatureFlag(featureFlag.value);
    store.pushToast('智能路由特性开关已更新');
  } catch (err: unknown) {
    store.pushToast(err instanceof Error ? err.message : '保存开关失败', 'error');
  }
}

function toggleListValue(list: string[], val: string): void {
  const idx = list.indexOf(val);
  if (idx >= 0) {
    list.splice(idx, 1);
  } else {
    list.push(val);
  }
}

onMounted(async () => {
  if (store.models.length === 0) {
    await store.loadModels().catch(() => undefined);
  }
  await Promise.all([loadWeights(), loadFallbackAndFlags()]);
});
</script>

<template>
  <section class="page-wrap">
    <h1>评分权重配置</h1>
    <p class="subtitle">
      配置 Stage 3 多维评分权重，总和必须为 100。支持全局、团队级、用户级差异化配置，并集成三层 Fallback 与灰度开关。
    </p>

    <div class="scope-tabs">
      <button
        type="button"
        class="tab-btn"
        :class="{ active: scope === 'global' }"
        @click="scope = 'global'; loadWeights()"
      >
        全局配置
      </button>
      <button
        type="button"
        class="tab-btn"
        :class="{ active: scope === 'team' }"
        @click="scope = 'team'; loadWeights()"
      >
        团队级
      </button>
      <button
        type="button"
        class="tab-btn"
        :class="{ active: scope === 'user' }"
        @click="scope = 'user'; loadWeights()"
      >
        用户级
      </button>

      <div v-if="scope === 'team'" class="scope-input">
        <span>团队 ID：</span>
        <input v-model="scopeTeamId" class="small-input" @change="loadWeights" />
      </div>
      <div v-if="scope === 'user'" class="scope-input">
        <span>用户 ID：</span>
        <input v-model="scopeUserId" class="small-input" @change="loadWeights" />
      </div>
    </div>

    <div class="card-panel section-card">
      <h3>{{ scopeHeading }}</h3>
      <p class="card-desc">未配置团队/用户级权重时，将自动回退使用全局默认配置。</p>

      <WeightSliders v-model="draft" />

      <div class="card-foot">
        <button type="button" class="btn-secondary" @click="handleResetWeights">恢复默认</button>
        <button
          type="button"
          class="btn-primary"
          :disabled="weightSum !== 100"
          data-testid="save-weights-btn"
          @click="handleSaveWeights"
        >
          保存{{ scope === 'global' ? '全局' : scope === 'team' ? '团队' : '用户' }}配置
        </button>
      </div>
    </div>

    <div class="two-grid">
      <!-- Three-Tier Fallback Panel -->
      <div v-if="fallbackPolicy" class="card-panel section-card">
        <h3>三层 Fallback 容灾配置与演练</h3>
        <p class="card-desc">Tier 1 模型级 → Tier 2 供应商级 → Tier 3 全局保底，保障 99.99% 可用性。</p>

        <div class="fb-form">
          <div class="fb-row">
            <label>启用容灾</label>
            <input v-model="fallbackPolicy.enabled" type="checkbox" />
          </div>
          <div class="fb-row">
            <label>Tier 3 全局保底模型</label>
            <select v-model="fallbackPolicy.globalDefaultModel" class="select-box mono">
              <option v-for="m in store.models" :key="m.modelName" :value="m.modelName">
                {{ m.modelName }}
              </option>
            </select>
          </div>
          <div class="fb-row">
            <label>供应商优先级</label>
            <span class="mono muted-txt">{{ fallbackPolicy.providerPriority.join(' › ') }}</span>
          </div>
        </div>

        <div class="divider" />

        <div class="sim-area">
          <div class="sim-title">一键演练故障降级</div>
          <div class="sim-row">
            <label>主模型</label>
            <select v-model="testPrimaryModel" class="select-box mono">
              <option v-for="m in store.models" :key="m.modelName" :value="m.modelName">
                {{ m.modelName }}
              </option>
            </select>
          </div>
          <div class="chip-select">
            <span class="chip-lbl">模拟故障供应商：</span>
            <button
              v-for="p in ['anthropic', 'openai', 'google', 'deepseek', 'xai']"
              :key="p"
              type="button"
              class="mini-chip mono"
              :class="{ on: testFailedProviders.includes(p) }"
              @click="toggleListValue(testFailedProviders, p)"
            >
              {{ p }}
            </button>
          </div>
          <div class="sim-actions">
            <button type="button" class="btn-secondary" @click="handleSaveFallback">保存策略</button>
            <button
              type="button"
              class="btn-primary"
              data-testid="test-fallback-btn"
              @click="handleTestFallback"
            >
              执行 Fallback 演练
            </button>
          </div>

          <div v-if="fallbackTestResult" class="fb-result" data-testid="fallback-test-result">
            <div class="fb-res-head">
              <span class="tier-pill">Tier {{ fallbackTestResult.tier }}</span>
              <strong class="mono">{{ fallbackTestResult.selectedModel }}</strong>
              <span class="muted-txt">({{ fallbackTestResult.selectedProvider }})</span>
            </div>
            <div v-for="st in fallbackTestResult.steps" :key="st.tier" class="fb-step">
              <span class="mono">T{{ st.tier }}</span> {{ st.reason }}
            </div>
          </div>
        </div>
      </div>

      <!-- Feature Flag Panel -->
      <div v-if="featureFlag" class="card-panel section-card">
        <h3>智能路由特性开关与灰度控制</h3>
        <p class="card-desc">控制总开关、显式模型透传及灰度放量比例，保存后即时生效。</p>

        <div class="fb-form">
          <div class="fb-row">
            <label>智能路由总开关</label>
            <input v-model="featureFlag.enabled" type="checkbox" />
          </div>
          <div class="fb-row">
            <label>显式指定 model 直接透传</label>
            <input v-model="featureFlag.allowExplicitModelBypass" type="checkbox" />
          </div>
          <div class="fb-row">
            <label>影子模式 (Shadow Mode)</label>
            <input v-model="featureFlag.shadowMode" type="checkbox" />
          </div>
          <div class="fb-row">
            <label>灰度放量比例 (%)</label>
            <input
              v-model.number="featureFlag.rolloutPercentage"
              type="number"
              min="0"
              max="100"
              class="small-input mono"
            />
          </div>
        </div>

        <div class="card-foot">
          <button type="button" class="btn-primary" @click="handleSaveFeatureFlag">
            保存开关配置
          </button>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.page-wrap {
  max-width: 1260px;
  margin: 0 auto;
}

h1 {
  font-size: 24px;
  color: #fff;
  margin-bottom: 6px;
}

.subtitle {
  font-size: 13px;
  color: var(--text-muted);
  margin-bottom: 18px;
}

.scope-tabs {
  display: flex;
  align-items: center;
  gap: 22px;
  border-bottom: 1px solid var(--border);
  margin-bottom: 18px;
}

.tab-btn {
  background: transparent;
  border: none;
  border-bottom: 2px solid transparent;
  color: var(--text-muted);
  padding: 10px 4px;
  font-size: 14px;
  cursor: pointer;
}

.tab-btn.active {
  color: #818cf8;
  border-bottom-color: var(--primary);
  font-weight: 600;
}

.scope-input {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
  color: var(--text-muted);
  padding-bottom: 6px;
}

.small-input {
  background: var(--bg-input);
  border: 1px solid var(--border-strong);
  color: #fff;
  padding: 5px 10px;
  border-radius: 6px;
  width: 140px;
  font-size: 13px;
}

.section-card {
  padding: 22px 26px;
  margin-bottom: 18px;
}

.section-card h3 {
  font-size: 16px;
  color: #fff;
  margin-bottom: 5px;
}

.card-desc {
  font-size: 12.5px;
  color: var(--text-dim);
  margin-bottom: 18px;
}

.card-foot {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 20px;
}

.two-grid {
  display: grid;
  grid-template-columns: 1.2fr 0.8fr;
  gap: 18px;
}

.fb-form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.fb-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 13px;
  color: #cbd5e1;
}

.select-box {
  background: var(--bg-input);
  border: 1px solid var(--border-strong);
  color: #fff;
  padding: 6px 10px;
  border-radius: 6px;
  font-size: 12.5px;
}

.muted-txt {
  color: var(--text-muted);
  font-size: 12px;
}

.divider {
  height: 1px;
  background: var(--border);
  margin: 16px 0;
}

.sim-area {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.sim-title {
  font-size: 13.5px;
  color: #fff;
  font-weight: 600;
}

.sim-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 13px;
  color: #cbd5e1;
}

.chip-select {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.chip-lbl {
  font-size: 12px;
  color: var(--text-muted);
}

.mini-chip {
  padding: 3px 9px;
  border-radius: 6px;
  border: 1px solid var(--border-strong);
  background: #141621;
  color: var(--text-muted);
  font-size: 11.5px;
  cursor: pointer;
}

.mini-chip.on {
  border-color: var(--red);
  background: rgba(248, 113, 113, 0.16);
  color: var(--red);
}

.sim-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}

.fb-result {
  background: #121521;
  border: 1px solid rgba(52, 211, 153, 0.35);
  border-radius: 9px;
  padding: 12px 14px;
  font-size: 12.5px;
}

.fb-res-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}

.tier-pill {
  padding: 2px 8px;
  border-radius: 5px;
  background: rgba(52, 211, 153, 0.16);
  color: var(--green);
  font-weight: 700;
}

.fb-step {
  color: var(--text-muted);
  line-height: 1.5;
}
</style>
