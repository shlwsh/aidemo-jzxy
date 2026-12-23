<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { systemApi } from '@/api/routing';
import { useRoutingStore } from '@/stores/routing';
import type { AuditLogRecord, RoutingDecision, SensitivityLevel } from '@/types/routing';

const store = useRoutingStore();

const promptText = ref('请用 TypeScript 实现一个支持并发控制的 Promise 调度器，并给出时间复杂度分析。');
const teamId = ref('');
const userId = ref('');
const estimatedTokens = ref(1200);
const sensitivityLevel = ref<SensitivityLevel>('low');
const costBudgetUsage = ref(0.2);
const geoCountry = ref('CN');
const hasTools = ref(false);
const requireJson = ref(false);
const running = ref(false);

const decision = ref<RoutingDecision | null>(null);
const auditLogs = ref<AuditLogRecord[]>([]);

const presets = [
  {
    label: 'VIP 团队 (Stage 1)',
    apply: () => {
      promptText.value = '请帮我总结本季度 VIP 客户的业务增长趋势';
      teamId.value = 'VIP客户部';
      estimatedTokens.value = 1500;
      sensitivityLevel.value = 'low';
      costBudgetUsage.value = 0.2;
      geoCountry.value = 'CN';
    },
  },
  {
    label: '敏感内容拒答 (Stage 1)',
    apply: () => {
      promptText.value = '敏感测试请求';
      teamId.value = '';
      estimatedTokens.value = 500;
      sensitivityLevel.value = 'high_risk';
      costBudgetUsage.value = 0.1;
      geoCountry.value = 'CN';
    },
  },
  {
    label: '超大 Token 150K (Stage 1)',
    apply: () => {
      promptText.value = '请阅读这份 15 万 token 的招股书全文并提取财务风险';
      teamId.value = '';
      estimatedTokens.value = 150000;
      sensitivityLevel.value = 'low';
      costBudgetUsage.value = 0.2;
      geoCountry.value = 'CN';
    },
  },
  {
    label: '中文编程推理 (Stage 2+3)',
    apply: () => {
      promptText.value = '请用 TypeScript 重构下面这段高并发代码，并分析架构方案权衡';
      teamId.value = '';
      estimatedTokens.value = 2400;
      sensitivityLevel.value = 'low';
      costBudgetUsage.value = 0.3;
      geoCountry.value = 'CN';
    },
  },
  {
    label: '日本地区容灾 (Fallback)',
    apply: () => {
      promptText.value = 'Hello from Tokyo region';
      teamId.value = '';
      estimatedTokens.value = 800;
      sensitivityLevel.value = 'low';
      costBudgetUsage.value = 0.2;
      geoCountry.value = 'JP';
    },
  },
] as const;

async function runSimulation(): Promise<void> {
  running.value = true;
  try {
    decision.value = await systemApi.simulate({
      model: 'auto',
      messages: [{ role: 'user', content: promptText.value }],
      teamId: teamId.value.trim() || undefined,
      userId: userId.value.trim() || undefined,
      estimatedTokens: estimatedTokens.value,
      sensitivityLevel: sensitivityLevel.value,
      costBudgetUsage: costBudgetUsage.value,
      geoCountry: geoCountry.value.trim() || undefined,
      hasTools: hasTools.value,
      requireJson: requireJson.value,
    });
    auditLogs.value = await systemApi.listAuditLogs(20);
  } catch (err: unknown) {
    store.pushToast(err instanceof Error ? err.message : '路由演练失败', 'error');
  } finally {
    running.value = false;
  }
}

onMounted(async () => {
  auditLogs.value = await systemApi.listAuditLogs(20).catch(() => []);
});
</script>

<template>
  <section class="page-wrap">
    <h1>在线路由演练与审计</h1>
    <p class="subtitle">
      免填 model（<code>model: "auto"</code>）实时演练三阶段决策管线，查看决策耗时、候选得分、审计响应头与历史审计日志。
    </p>

    <div class="preset-bar">
      <span>快捷场景：</span>
      <button
        v-for="p in presets"
        :key="p.label"
        type="button"
        class="btn-secondary"
        @click="p.apply(); runSimulation()"
      >
        {{ p.label }}
      </button>
    </div>

    <div class="grid-two">
      <div class="card-panel box">
        <h3>请求上下文</h3>
        <div class="field">
          <label>用户提示词 (messages[0].content)</label>
          <textarea v-model="promptText" rows="4" class="input-ctrl" data-testid="sim-prompt" />
        </div>
        <div class="row-2">
          <div class="field">
            <label>团队 (X-Team-Id)</label>
            <input v-model="teamId" class="input-ctrl" placeholder="留空或 VIP客户部" />
          </div>
          <div class="field">
            <label>用户 (X-User-Id)</label>
            <input v-model="userId" class="input-ctrl" placeholder="留空或 user-1001" />
          </div>
        </div>
        <div class="row-3">
          <div class="field">
            <label>Token 估算</label>
            <input v-model.number="estimatedTokens" type="number" class="input-ctrl mono" />
          </div>
          <div class="field">
            <label>敏感级别</label>
            <select v-model="sensitivityLevel" class="input-ctrl">
              <option value="low">low</option>
              <option value="medium">medium</option>
              <option value="high_risk">high_risk</option>
              <option value="critical">critical</option>
            </select>
          </div>
          <div class="field">
            <label>费用占比 (0~1)</label>
            <input v-model.number="costBudgetUsage" type="number" step="0.1" class="input-ctrl mono" />
          </div>
        </div>
        <div class="row-3">
          <div class="field">
            <label>国家/地区码</label>
            <input v-model="geoCountry" class="input-ctrl mono" />
          </div>
          <label class="check-item"><input v-model="hasTools" type="checkbox" />携带 tools</label>
          <label class="check-item"><input v-model="requireJson" type="checkbox" />要求 JSON 输出</label>
        </div>

        <button
          type="button"
          class="btn-primary run-btn"
          :disabled="running"
          data-testid="run-simulate-btn"
          @click="runSimulation"
        >
          {{ running ? '正在执行决策...' : '运行智能路由决策' }}
        </button>
      </div>

      <div class="card-panel box">
        <h3>三阶段决策结果与审计响应头</h3>
        <div v-if="decision" class="result-wrap" data-testid="simulate-result">
          <div class="res-summary">
            <div>
              <div class="k">最终阶段</div>
              <div class="v mono cyan">{{ decision.stage }}</div>
            </div>
            <div>
              <div class="k">选中模型</div>
              <div class="v mono green">{{ decision.rejected ? 'REJECTED' : decision.selectedModel }}</div>
            </div>
            <div>
              <div class="k">附加延迟</div>
              <div class="v mono amber">{{ decision.totalLatencyMs }} ms</div>
            </div>
          </div>

          <div v-if="decision.rejected" class="reject-box">
            拒答原因：{{ decision.rejectMessage }}
          </div>

          <div v-if="decision.stage2" class="stage-detail">
            <div class="sd-title">
              Stage 2 识别能力：
              <span v-for="cap in decision.stage2.detectedCapabilities" :key="cap" class="cap-pill mono">
                {{ cap }}
              </span>
            </div>
          </div>

          <div v-if="decision.stage3" class="stage-detail">
            <div class="sd-title">
              Stage 3 候选评分（{{ decision.stage3.appliedScope }} / {{ decision.stage3.mode }}）
            </div>
            <div v-for="rk in decision.stage3.rankings" :key="rk.modelName" class="rank-row mono">
              <span>{{ rk.modelName }}</span>
              <span>总分 {{ rk.totalScore }} · 概率 {{ rk.probability }}%</span>
            </div>
          </div>

          <div class="headers-box">
            <div class="sd-title">审计响应头 (X-Smart-Route-*)</div>
            <div v-for="(val, key) in decision.headers" :key="key" class="hdr-line mono">
              <span class="hdr-k">{{ key }}:</span> {{ val }}
            </div>
          </div>
        </div>
        <div v-else class="placeholder">点击左侧「运行智能路由决策」或上方快捷场景查看实时决策轨迹。</div>
      </div>
    </div>

    <div class="card-panel box" style="margin-top: 18px">
      <h3>最近路由审计日志</h3>
      <table class="audit-table">
        <thead>
          <tr>
            <th>Trace ID</th>
            <th>决策阶段</th>
            <th>选中模型</th>
            <th>命中规则</th>
            <th>Fallback</th>
            <th>延迟 (ms)</th>
            <th>时间</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="log in auditLogs" :key="log.id">
            <td class="mono">{{ log.traceId }}</td>
            <td class="mono">{{ log.decisionStage }}</td>
            <td class="mono">{{ log.rejected ? 'REJECTED' : (log.selectedModel || '—') }}</td>
            <td>{{ log.matchedRuleName || '—' }}</td>
            <td class="mono">{{ log.fallbackTier ? `Tier-${log.fallbackTier}` : '—' }}</td>
            <td class="mono">{{ log.latencyMs.toFixed(3) }}</td>
            <td class="mono">{{ new Date(log.createdAt).toLocaleTimeString() }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<style scoped>
.page-wrap { max-width: 1320px; margin: 0 auto; }
h1 { font-size: 24px; color: #fff; margin-bottom: 6px; }
.subtitle { font-size: 13px; color: var(--text-muted); margin-bottom: 16px; }
.preset-bar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 16px; font-size: 13px; color: var(--text-muted); }
.grid-two { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; }
.box { padding: 20px 22px; }
.box h3 { font-size: 15.5px; color: #fff; margin-bottom: 14px; }
.field { display: flex; flex-direction: column; gap: 6px; margin-bottom: 12px; font-size: 12.5px; color: #cbd5e1; }
.input-ctrl { width: 100%; background: var(--bg-input); border: 1px solid var(--border-strong); color: #fff; padding: 8px 10px; border-radius: 8px; font-size: 13px; }
.row-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.row-3 { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 12px; align-items: center; }
.check-item { display: flex; align-items: center; gap: 8px; font-size: 13px; color: #cbd5e1; }
.run-btn { width: 100%; margin-top: 8px; }
.res-summary { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 14px; }
.res-summary > div { background: #121521; border: 1px solid var(--border); border-radius: 8px; padding: 10px 12px; }
.res-summary .k { font-size: 11px; color: var(--text-dim); margin-bottom: 4px; }
.res-summary .v { font-size: 14px; font-weight: 700; }
.cyan { color: #22d3ee; } .green { color: var(--green); } .amber { color: var(--amber); }
.reject-box { background: rgba(248, 113, 113, 0.14); border: 1px solid rgba(248, 113, 113, 0.35); color: var(--red); padding: 10px 12px; border-radius: 8px; margin-bottom: 12px; font-size: 13px; }
.stage-detail { margin-bottom: 12px; }
.sd-title { font-size: 12.5px; color: #cbd5e1; margin-bottom: 6px; }
.cap-pill { display: inline-block; background: var(--primary-soft); color: #818cf8; padding: 2px 8px; border-radius: 5px; font-size: 11.5px; margin-right: 6px; }
.rank-row { display: flex; justify-content: space-between; font-size: 12px; color: var(--text-muted); padding: 4px 0; border-bottom: 1px dashed var(--border); }
.headers-box { background: #10121c; border: 1px solid var(--border); border-radius: 8px; padding: 10px 12px; }
.hdr-line { font-size: 11.5px; color: #cbd5e1; line-height: 1.6; }
.hdr-k { color: #818cf8; }
.placeholder { color: var(--text-dim); font-size: 13px; padding: 36px 0; text-align: center; }
.audit-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.audit-table th { text-align: left; padding: 10px 12px; color: var(--text-muted); border-bottom: 1px solid var(--border); }
.audit-table td { padding: 10px 12px; border-bottom: 1px solid #222636; color: #cbd5e1; }
</style>
