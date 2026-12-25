<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue';
import { modelsApi } from '@/api/routing/models';
import { useRoutingStore } from '@/stores/routing';
import type { RoutingModel } from '@/types/routing';

interface RouteMeta {
  stage: string;
  selectedModel: string;
  executedModel: string;
  provider: string;
  capabilities: string[];
  routeLatencyMs: string;
  upstreamLatencyMs: string;
  fallbackUsed: boolean;
  fallbackTier: string | null;
  rule: string | null;
  score: string | null;
  executedBy: string;
  tokens?: { prompt?: number; completion?: number; total?: number };
}

interface UiMessage {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  reasoning?: string;
  imageDataUrl?: string;
  routeMeta?: RouteMeta;
  error?: string;
  loading?: boolean;
  showReasoning?: boolean;
  createdAt: string;
}

const store = useRoutingStore();
const selectedMode = ref<string>('auto');
const streamMode = ref<boolean>(true);
const liveOnly = ref<boolean>(true);
const promptInput = ref<string>('');
const attachedImage = ref<{ dataUrl: string; name: string } | null>(null);
const sending = ref<boolean>(false);
const messages = ref<UiMessage[]>([]);
const messagesPane = ref<HTMLElement | null>(null);
const fileInput = ref<HTMLInputElement | null>(null);
let nextMsgId = 1;

const liveModels = computed(() => store.models.filter((m) => m.isLiveConfigured));

function scrollToBottom(): void {
  void nextTick(() => {
    if (messagesPane.value) {
      messagesPane.value.scrollTop = messagesPane.value.scrollHeight;
    }
  });
}

function handleFileSelect(event: Event): void {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    if (typeof reader.result === 'string') {
      attachedImage.value = { dataUrl: reader.result, name: file.name };
    }
  };
  reader.readAsDataURL(file);
  input.value = '';
}

function handlePaste(event: ClipboardEvent): void {
  const items = event.clipboardData?.items;
  if (!items) return;
  for (const item of items) {
    if (item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (!file) continue;
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          attachedImage.value = { dataUrl: reader.result, name: 'clipboard-image.png' };
          store.pushToast('已从剪贴板粘贴图片，将自动路由至 Qwen4 视觉模型', 'info');
        }
      };
      reader.readAsDataURL(file);
      break;
    }
  }
}

function generateSampleDiagnosticImage(): void {
  const canvas = document.createElement('canvas');
  canvas.width = 560;
  canvas.height = 200;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 560, 200);
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 2;
  ctx.strokeRect(12, 12, 536, 176);

  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('AI Gateway Smart Route Status Card', 28, 48);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = '15px monospace';
  ctx.fillText('1. qwen4-35b-a3b-mtp  [Atlas LAN]   Vision: OK', 28, 88);
  ctx.fillText('2. deepseek-flash     [DeepSeek]    Coding: OK', 28, 118);
  ctx.fillText('3. Qwen/Qwen3.8-27B   [SiliconFlow] Chat:   OK', 28, 148);

  ctx.fillStyle = '#34d399';
  ctx.font = 'bold 14px sans-serif';
  ctx.fillText('TypeScript LLM Gateway Engine  |  Latency < 10ms', 28, 176);

  attachedImage.value = {
    dataUrl: canvas.toDataURL('image/png'),
    name: 'gateway-status-sample.png',
  };
  if (!promptInput.value.trim()) {
    promptInput.value = '请识别图片中的所有文字信息，并总结每个模型负责的能力。';
  }
  store.pushToast('已生成测试图片，点击发送验证 Qwen4 视觉智能路由', 'info');
}

function applyPreset(type: 'vision' | 'coding' | 'chat' | 'reasoning'): void {
  selectedMode.value = 'auto';
  if (type === 'vision') {
    generateSampleDiagnosticImage();
    return;
  }
  attachedImage.value = null;
  if (type === 'coding') {
    promptInput.value = '请用 TypeScript 写一个线程/并发安全的滑动窗口限流器核心代码，并简述复杂度。';
  } else if (type === 'chat') {
    promptInput.value = '请用简洁优美的中文介绍一下智能 AI 路由网关对企业多模型治理的价值（150字以内）。';
  } else if (type === 'reasoning') {
    promptInput.value = '请逐步分析并推理：在多模型网关中，熔断器从 OPEN 进入 HALF_OPEN 时应该如何避免惊群效应？';
  }
}

async function quickToggleModelHealth(m: RoutingModel): Promise<void> {
  try {
    await modelsApi.setHealth(m.modelName, !m.isHealthy);
    store.models = await modelsApi.list();
    store.pushToast(
      `${m.modelName} 已切换为 ${!m.isHealthy ? '健康' : '模拟故障（用于验证自动切换）'}`,
      'info',
    );
  } catch (err) {
    store.pushToast(err instanceof Error ? err.message : '操作失败', 'error');
  }
}

function buildOpenAiMessages(): Array<{ role: string; content: unknown }> {
  const history = messages.value
    .filter((m) => !m.loading && !m.error)
    .slice(-8)
    .map((m) => {
      if (m.role === 'user' && m.imageDataUrl) {
        return {
          role: 'user',
          content: [
            { type: 'text', text: m.text || '请解析这张图片的内容' },
            { type: 'image_url', image_url: { url: m.imageDataUrl } },
          ],
        };
      }
      return { role: m.role, content: m.text };
    });
  return history;
}

async function sendMessage(): Promise<void> {
  const text = promptInput.value.trim();
  const img = attachedImage.value;
  if ((!text && !img) || sending.value) return;

  const userMsg: UiMessage = {
    id: nextMsgId++,
    role: 'user',
    text: text || '请解析这张图片中的内容',
    imageDataUrl: img?.dataUrl,
    createdAt: new Date().toLocaleTimeString(),
  };
  messages.value.push(userMsg);
  promptInput.value = '';
  attachedImage.value = null;
  scrollToBottom();

  const assistantMsg: UiMessage = {
    id: nextMsgId++,
    role: 'assistant',
    text: '',
    reasoning: '',
    loading: true,
    showReasoning: false,
    createdAt: new Date().toLocaleTimeString(),
  };
  messages.value.push(assistantMsg);
  const reactiveAssistant = messages.value[messages.value.length - 1]!;
  sending.value = true;
  scrollToBottom();

  const payload = {
    model: selectedMode.value,
    messages: buildOpenAiMessages(),
    stream: streamMode.value,
    live_only: liveOnly.value,
    temperature: 0.4,
    max_tokens: 1024,
  };

  try {
    const res = await fetch('/gatewayApi/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(liveOnly.value ? { 'x-live-models-only': 'true' } : {}),
      },
      body: JSON.stringify(payload),
    });

    const selectedModel = res.headers.get('x-smart-route-model') ?? selectedMode.value;
    const executedModel = res.headers.get('x-llm-executed-model') ?? selectedModel;
    const capsRaw = res.headers.get('x-smart-route-capabilities') ?? '';
    const routeMeta: RouteMeta = {
      stage: res.headers.get('x-smart-route-stage') ?? 'unknown',
      selectedModel,
      executedModel,
      provider:
        res.headers.get('x-llm-executed-provider') ??
        res.headers.get('x-smart-route-provider') ??
        'unknown',
      capabilities: capsRaw ? capsRaw.split(',').filter(Boolean) : [],
      routeLatencyMs: res.headers.get('x-smart-route-latency-ms') ?? '0',
      upstreamLatencyMs: res.headers.get('x-llm-upstream-latency-ms') ?? '-',
      fallbackUsed: res.headers.get('x-llm-fallback-used') === 'true',
      fallbackTier: res.headers.get('x-smart-route-fallback-tier'),
      rule: res.headers.get('x-smart-route-rule')
        ? decodeURIComponent(res.headers.get('x-smart-route-rule')!)
        : null,
      score: res.headers.get('x-smart-route-score'),
      executedBy: res.headers.get('x-llm-executed-model') ? 'ts-llm-gateway' : 'ts-mock',
    };
    reactiveAssistant.routeMeta = routeMeta;

    if (!res.ok) {
      const errText = await res.text();
      let detail = errText;
      try {
        const j = JSON.parse(errText) as { errorDetail?: string; message?: string };
        detail = j.errorDetail ?? j.message ?? errText;
      } catch {
        // raw
      }
      reactiveAssistant.error = `请求失败 (${res.status}): ${detail}`;
      reactiveAssistant.loading = false;
      return;
    }

    if (streamMode.value && res.headers.get('content-type')?.includes('text/event-stream')) {
      const reader = res.body?.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      if (reader) {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line.startsWith('data:')) continue;
            const dataStr = line.slice(5).trim();
            if (!dataStr || dataStr === '[DONE]') continue;
            try {
              const chunk = JSON.parse(dataStr) as {
                choices?: Array<{
                  delta?: { content?: string; reasoning_content?: string };
                }>;
              };
              const delta = chunk.choices?.[0]?.delta;
              if (delta?.reasoning_content) {
                reactiveAssistant.reasoning = (reactiveAssistant.reasoning ?? '') + delta.reasoning_content;
              }
              if (delta?.content) {
                reactiveAssistant.text += delta.content;
              }
              scrollToBottom();
            } catch {
              // ignore partial chunk
            }
          }
        }
      }
      if (!reactiveAssistant.text && reactiveAssistant.reasoning) {
        reactiveAssistant.text = reactiveAssistant.reasoning;
        reactiveAssistant.reasoning = '';
      }
      reactiveAssistant.loading = false;
    } else {
      const data = (await res.json()) as {
        choices?: Array<{
          message?: { content?: string; reasoning_content?: string };
        }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
        smart_route?: {
          executed_model?: string;
          executed_provider?: string;
          upstream_latency_ms?: number;
          fallback_used?: boolean;
          executed_by?: string;
          detected_capabilities?: string[];
        };
      };
      const msg = data.choices?.[0]?.message;
      reactiveAssistant.text = msg?.content || msg?.reasoning_content || '（上游返回空内容）';
      if (msg?.content && msg?.reasoning_content) {
        reactiveAssistant.reasoning = msg.reasoning_content;
      }
      if (data.smart_route && reactiveAssistant.routeMeta) {
        reactiveAssistant.routeMeta = {
          ...reactiveAssistant.routeMeta,
          executedModel: data.smart_route.executed_model ?? reactiveAssistant.routeMeta.executedModel,
          provider: data.smart_route.executed_provider ?? reactiveAssistant.routeMeta.provider,
          upstreamLatencyMs:
            data.smart_route.upstream_latency_ms !== undefined
              ? String(data.smart_route.upstream_latency_ms)
              : reactiveAssistant.routeMeta.upstreamLatencyMs,
          fallbackUsed: Boolean(data.smart_route.fallback_used ?? reactiveAssistant.routeMeta.fallbackUsed),
          executedBy: data.smart_route.executed_by ?? reactiveAssistant.routeMeta.executedBy,
          capabilities:
            data.smart_route.detected_capabilities ?? reactiveAssistant.routeMeta.capabilities,
          tokens: data.usage
            ? {
                prompt: data.usage.prompt_tokens,
                completion: data.usage.completion_tokens,
                total: data.usage.total_tokens,
              }
            : undefined,
        };
      }
      reactiveAssistant.loading = false;
    }

    // Refresh model latencies / health in background
    void modelsApi.list().then((list) => {
      store.models = list;
    });
  } catch (err) {
    reactiveAssistant.error = err instanceof Error ? err.message : '网络请求异常';
    reactiveAssistant.loading = false;
  } finally {
    sending.value = false;
    scrollToBottom();
  }
}

function clearChat(): void {
  messages.value = [];
}

onMounted(async () => {
  try {
    store.models = await modelsApi.list();
  } catch {
    // ignore
  }
});
</script>

<template>
  <div class="chat-layout">
    <!-- Left Control Sidebar -->
    <aside class="chat-sidebar card-panel">
      <div class="side-section">
        <div class="side-title">路由模式</div>
        <select v-model="selectedMode" class="mode-select">
          <option value="auto">✨ 智能路由 auto（三模型自动切换）</option>
          <option v-for="m in liveModels" :key="m.modelName" :value="m.modelName">
            手动指定：{{ m.displayName }} ({{ m.modelName }})
          </option>
        </select>

        <div class="toggle-list">
          <label class="toggle-item">
            <input v-model="streamMode" type="checkbox" />
            <span>SSE 流式输出</span>
          </label>
          <label class="toggle-item">
            <input v-model="liveOnly" type="checkbox" />
            <span>仅路由真实接入模型</span>
          </label>
        </div>
      </div>

      <div class="side-section">
        <div class="side-title">一键验证智能切换</div>
        <div class="preset-list">
          <button type="button" class="preset-btn" @click="applyPreset('vision')">
            <span class="p-title">📷 图片解析（多模态）</span>
            <span class="p-sub">自动命中 qwen4-35b-a3b-mtp</span>
          </button>
          <button type="button" class="preset-btn" @click="applyPreset('coding')">
            <span class="p-title">💻 TypeScript 编程代码任务</span>
            <span class="p-sub">自动命中 deepseek-flash</span>
          </button>
          <button type="button" class="preset-btn" @click="applyPreset('reasoning')">
            <span class="p-title">🧠 架构逻辑推理分析</span>
            <span class="p-sub">自动命中 deepseek-flash</span>
          </button>
          <button type="button" class="preset-btn" @click="applyPreset('chat')">
            <span class="p-title">💬 中文文案通用对话</span>
            <span class="p-sub">自动命中 Qwen/Qwen3.8-27B</span>
          </button>
        </div>
      </div>

      <div class="side-section">
        <div class="side-title">在线真实模型池 ({{ liveModels.length }})</div>
        <div class="live-pool">
          <div v-for="m in liveModels" :key="m.modelName" class="pool-row">
            <div class="pool-main">
              <span class="dot" :class="m.isHealthy && m.isActive ? 'dot-ok' : 'dot-err'" />
              <div class="pool-text">
                <div class="pool-name">{{ m.modelName }}</div>
                <div class="pool-meta mono">
                  {{ m.providerCode }} · {{ m.avgLatencyMs }}ms
                  <span v-if="m.supportsVision" class="vision-tag">视觉</span>
                </div>
              </div>
            </div>
            <button
              type="button"
              class="mini-btn"
              @click="quickToggleModelHealth(m)"
            >
              {{ m.isHealthy ? '设故障' : '恢复' }}
            </button>
          </div>
        </div>
      </div>
    </aside>

    <!-- Main Chat Area -->
    <section class="chat-main card-panel">
      <div class="chat-header">
        <div>
          <h1 class="chat-title">智能路由统一对话入口</h1>
          <p class="chat-sub">
            支持多模态图片解析（Qwen4）、代码与推理（DeepSeek Flash）、中文对话（Qwen3.8-27B）自动路由与容灾切换
          </p>
        </div>
        <button type="button" class="btn-secondary" @click="clearChat">清空会话</button>
      </div>

      <div ref="messagesPane" class="messages-pane">
        <div v-if="messages.length === 0" class="empty-state">
          <div class="empty-icon">⚡</div>
          <h2>发送文本或上传图片，体验三模型智能路由</h2>
          <p>
            当前模式：<strong>{{ selectedMode === 'auto' ? '智能路由 (auto)' : selectedMode }}</strong>
            · 点击左侧预设场景或直接粘贴/上传图片开始验证。
          </p>
        </div>

        <div
          v-for="msg in messages"
          :key="msg.id"
          class="msg-row"
          :class="msg.role === 'user' ? 'msg-user' : 'msg-assistant'"
        >
          <div class="msg-bubble">
            <div v-if="msg.role === 'assistant' && msg.routeMeta" class="route-strip">
              <span class="route-chip model-chip mono">{{ msg.routeMeta.executedModel }}</span>
              <span class="route-chip stage-chip">{{ msg.routeMeta.stage }}</span>
              <span class="route-chip engine-chip">{{ msg.routeMeta.executedBy }}</span>
              <span
                v-for="cap in msg.routeMeta.capabilities"
                :key="cap"
                class="route-chip cap-chip"
              >
                {{ cap }}
              </span>
              <span v-if="msg.routeMeta.fallbackUsed || msg.routeMeta.fallbackTier" class="route-chip fb-chip">
                Fallback 已触发
              </span>
              <span class="route-latency mono">
                路由 {{ msg.routeMeta.routeLatencyMs }}ms
                <template v-if="msg.routeMeta.upstreamLatencyMs !== '-'">
                  · 上游 {{ msg.routeMeta.upstreamLatencyMs }}ms
                </template>
              </span>
            </div>

            <div v-if="msg.imageDataUrl" class="img-preview-box">
              <img :src="msg.imageDataUrl" alt="uploaded" class="msg-img" />
            </div>

            <div v-if="msg.reasoning" class="reasoning-box">
              <button
                type="button"
                class="reasoning-toggle"
                @click="msg.showReasoning = !msg.showReasoning"
              >
                {{ msg.showReasoning ? '▼ 隐藏思考过程' : '▶ 查看模型思考过程' }}
              </button>
              <pre v-if="msg.showReasoning" class="reasoning-text">{{ msg.reasoning }}</pre>
            </div>

            <div v-if="msg.error" class="msg-error">{{ msg.error }}</div>
            <div v-else-if="msg.loading && !msg.text" class="typing-dots">正在通过网关调用上游模型...</div>
            <div v-else class="msg-content">{{ msg.text }}</div>
          </div>
        </div>
      </div>

      <!-- Composer -->
      <div class="composer">
        <div v-if="attachedImage" class="attach-bar">
          <img :src="attachedImage.dataUrl" alt="preview" class="attach-thumb" />
          <span class="attach-name mono">{{ attachedImage.name }}</span>
          <span class="badge-vision">将触发 vision → Qwen4</span>
          <button type="button" class="remove-attach" @click="attachedImage = null">移除</button>
        </div>

        <div class="composer-row">
          <input
            ref="fileInput"
            type="file"
            accept="image/*"
            class="hidden-file"
            @change="handleFileSelect"
          />
          <button
            type="button"
            class="btn-secondary icon-btn"
            title="上传图片（Qwen4 视觉解析）"
            @click="fileInput?.click()"
          >
            📷 上传图片
          </button>
          <button
            type="button"
            class="btn-secondary icon-btn"
            title="生成一张测试图片用于验证 Qwen4 视觉识别"
            @click="generateSampleDiagnosticImage"
          >
            🖼 测试图
          </button>

          <textarea
            v-model="promptInput"
            class="prompt-input"
            rows="2"
            placeholder="输入问题，或直接 Ctrl+V 粘贴图片…（Enter 发送，Shift+Enter 换行）"
            @paste="handlePaste"
            @keydown.enter.exact.prevent="sendMessage"
          />

          <button
            type="button"
            class="btn-primary send-btn"
            :disabled="sending || (!promptInput.trim() && !attachedImage)"
            @click="sendMessage"
          >
            {{ sending ? '生成中...' : '发送' }}
          </button>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.chat-layout {
  display: grid;
  grid-template-columns: 310px 1fr;
  gap: 18px;
  height: calc(100vh - 110px);
  min-height: 540px;
}

.chat-sidebar {
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 18px;
  overflow-y: auto;
}

.side-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.side-title {
  font-size: 12px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: var(--text-muted);
}

.mode-select {
  background: var(--bg-input);
  border: 1px solid var(--border-strong);
  color: var(--text-main);
  padding: 9px 10px;
  border-radius: 8px;
  font-size: 12.5px;
}

.toggle-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.toggle-item {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
  color: var(--text-main);
  cursor: pointer;
}

.preset-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.preset-btn {
  text-align: left;
  background: var(--bg-elevated);
  border: 1px solid var(--border);
  border-radius: 9px;
  padding: 10px 12px;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 3px;
  transition: border-color 0.16s ease, background 0.16s ease;
}

.preset-btn:hover {
  border-color: var(--primary);
  background: #23273b;
}

.p-title {
  font-size: 13px;
  font-weight: 600;
  color: #fff;
}

.p-sub {
  font-size: 11.5px;
  color: var(--text-muted);
}

.live-pool {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.pool-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--bg-elevated);
  border: 1px solid var(--border);
}

.pool-main {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.pool-text {
  min-width: 0;
}

.pool-name {
  font-size: 12px;
  font-weight: 600;
  color: #fff;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pool-meta {
  font-size: 11px;
  color: var(--text-muted);
}

.vision-tag {
  margin-left: 4px;
  color: var(--purple);
}

.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
}
.dot-ok { background: var(--green); }
.dot-err { background: var(--red); }

.mini-btn {
  background: transparent;
  border: 1px solid var(--border-strong);
  color: var(--text-muted);
  font-size: 11px;
  padding: 3px 7px;
  border-radius: 6px;
  cursor: pointer;
  flex-shrink: 0;
}

.mini-btn:hover {
  color: #fff;
  border-color: var(--primary);
}

.chat-main {
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.chat-header {
  padding: 14px 20px;
  border-bottom: 1px solid var(--border);
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.chat-title {
  font-size: 17px;
  font-weight: 700;
  color: #fff;
}

.chat-sub {
  font-size: 12px;
  color: var(--text-muted);
  margin-top: 3px;
}

.messages-pane {
  flex: 1;
  overflow-y: auto;
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.empty-state {
  margin: auto;
  text-align: center;
  max-width: 480px;
  color: var(--text-muted);
}

.empty-icon {
  font-size: 34px;
  margin-bottom: 10px;
}

.empty-state h2 {
  font-size: 17px;
  color: #fff;
  margin-bottom: 8px;
}

.msg-row {
  display: flex;
}

.msg-user {
  justify-content: flex-end;
}

.msg-assistant {
  justify-content: flex-start;
}

.msg-bubble {
  max-width: 85%;
  border-radius: 12px;
  padding: 12px 15px;
  font-size: 14px;
  line-height: 1.65;
}

.msg-user .msg-bubble {
  background: #272d4d;
  border: 1px solid rgba(99, 102, 241, 0.45);
  color: #fff;
}

.msg-assistant .msg-bubble {
  background: var(--bg-elevated);
  border: 1px solid var(--border-strong);
  color: var(--text-main);
  width: 100%;
}

.route-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding-bottom: 9px;
  margin-bottom: 10px;
  border-bottom: 1px solid var(--border);
  font-size: 11.5px;
}

.route-chip {
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid transparent;
}

.model-chip { background: rgba(52, 211, 153, 0.16); color: var(--green); border-color: rgba(52, 211, 153, 0.35); font-weight: 600; }
.stage-chip { background: rgba(99, 102, 241, 0.18); color: #a5b4fc; border-color: rgba(99, 102, 241, 0.35); }
.engine-chip { background: rgba(251, 191, 36, 0.14); color: var(--amber); border-color: rgba(251, 191, 36, 0.3); }
.cap-chip { background: rgba(167, 139, 250, 0.15); color: var(--purple); }
.fb-chip { background: rgba(248, 113, 113, 0.16); color: var(--red); border-color: rgba(248, 113, 113, 0.35); }

.route-latency {
  margin-left: auto;
  color: var(--text-dim);
  font-size: 11px;
}

.img-preview-box {
  margin-bottom: 8px;
}

.msg-img {
  max-width: 360px;
  max-height: 220px;
  border-radius: 8px;
  border: 1px solid var(--border-strong);
  display: block;
}

.reasoning-box {
  margin-bottom: 10px;
}

.reasoning-toggle {
  background: transparent;
  border: none;
  color: var(--text-muted);
  font-size: 12px;
  cursor: pointer;
}

.reasoning-text {
  margin-top: 6px;
  padding: 10px;
  background: var(--bg-input);
  border-radius: 8px;
  font-size: 12px;
  color: var(--text-muted);
  white-space: pre-wrap;
  max-height: 220px;
  overflow-y: auto;
}

.msg-content {
  white-space: pre-wrap;
  word-break: break-word;
}

.msg-error {
  color: var(--red);
  font-size: 13px;
}

.typing-dots {
  color: var(--text-muted);
  font-size: 13px;
}

.composer {
  border-top: 1px solid var(--border);
  padding: 12px 16px;
  background: var(--bg-top);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.attach-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 10px;
  background: var(--bg-elevated);
  border: 1px solid rgba(167, 139, 250, 0.35);
  border-radius: 8px;
  font-size: 12px;
}

.attach-thumb {
  height: 36px;
  border-radius: 4px;
}

.attach-name {
  color: var(--text-main);
}

.badge-vision {
  background: rgba(167, 139, 250, 0.16);
  color: var(--purple);
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
}

.remove-attach {
  margin-left: auto;
  background: transparent;
  border: none;
  color: var(--red);
  cursor: pointer;
  font-size: 12px;
}

.composer-row {
  display: flex;
  align-items: flex-end;
  gap: 8px;
}

.hidden-file {
  display: none;
}

.icon-btn {
  padding: 9px 11px;
  font-size: 12.5px;
  white-space: nowrap;
}

.prompt-input {
  flex: 1;
  background: var(--bg-input);
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  color: var(--text-main);
  padding: 9px 12px;
  font-size: 13.5px;
  resize: none;
}

.send-btn {
  padding: 10px 20px;
}
</style>
