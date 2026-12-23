<script setup lang="ts">
import { computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useRoutingStore } from '@/stores/routing';

const route = useRoute();
const router = useRouter();
const store = useRoutingStore();

const isRoutingSection = computed(() => route.path.startsWith('/routing'));
const liveModelCount = computed(() => store.models.filter((m) => m.isLiveConfigured).length);

const subTabs = [
  { path: '/routing/rules', label: '路由规则管理' },
  { path: '/routing/matrix', label: '能力矩阵管理' },
  { path: '/routing/weights', label: '评分权重与容灾' },
  { path: '/routing/playground', label: '在线演练与审计' },
] as const;

onMounted(() => {
  void store.loadModels().catch(() => {
    // Models will retry when views load
  });
});
</script>

<template>
  <div class="shell">
    <header class="topbar">
      <div class="brand-area">
        <span class="brand-dot" />
        <span class="brand-title">AI 网关控制台</span>
      </div>
      <nav class="main-nav">
        <button
          type="button"
          class="nav-item nav-btn"
          :class="{ active: route.path === '/chat' }"
          @click="router.push('/chat')"
        >
          智能对话
        </button>
        <button
          type="button"
          class="nav-item nav-btn"
          :class="{ active: route.path === '/models' }"
          @click="router.push('/models')"
        >
          模型管理 ({{ liveModelCount }}/{{ store.models.length || 6 }})
        </button>
        <button
          type="button"
          class="nav-item nav-btn"
          :class="{ active: isRoutingSection }"
          @click="router.push('/routing/rules')"
        >
          智能路由
        </button>
      </nav>
      <div class="top-right">
        <a class="swagger-link" href="/gatewayApi/swagger-ui/" target="_blank" rel="noreferrer">
          OpenAPI 文档
        </a>
        <span class="ts-badge">Rust + TS Gateway</span>
      </div>
    </header>

    <div v-if="isRoutingSection" class="subbar">
      <button
        v-for="tab in subTabs"
        :key="tab.path"
        type="button"
        class="sub-tab"
        :class="{ active: route.path === tab.path }"
        @click="router.push(tab.path)"
      >
        {{ tab.label }}
      </button>
    </div>

    <main class="content-scroll">
      <RouterView />
    </main>

    <div class="toast-stack" aria-live="polite">
      <div
        v-for="toast in store.toasts"
        :key="toast.id"
        class="toast-item"
        :class="`toast-${toast.type}`"
      >
        {{ toast.message }}
      </div>
    </div>
  </div>
</template>

<style scoped>
.shell {
  height: 100vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.topbar {
  height: 56px;
  background: var(--bg-top);
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  padding: 0 28px;
  gap: 24px;
  flex-shrink: 0;
}

.brand-area {
  display: flex;
  align-items: center;
  gap: 10px;
}

.brand-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #22d3ee;
  box-shadow: 0 0 10px rgba(34, 211, 238, 0.7);
}

.brand-title {
  font-size: 16px;
  font-weight: 700;
  color: #fff;
  letter-spacing: 0.3px;
}

.main-nav {
  display: flex;
  gap: 6px;
  flex: 1;
}

.nav-item {
  font-size: 13.5px;
  padding: 7px 14px;
  border-radius: 8px;
  color: var(--text-muted);
}

.nav-btn {
  background: transparent;
  border: none;
  cursor: pointer;
  transition: color 0.16s ease, background 0.16s ease;
}

.nav-btn:hover {
  color: #fff;
  background: rgba(255, 255, 255, 0.05);
}

.nav-item.active {
  background: #242736;
  color: #fff;
  font-weight: 600;
}

.top-right {
  display: flex;
  align-items: center;
  gap: 12px;
}

.swagger-link {
  color: #818cf8;
  font-size: 12.5px;
  text-decoration: none;
}

.swagger-link:hover {
  text-decoration: underline;
}

.ts-badge {
  font-family: var(--mono);
  font-size: 11px;
  padding: 3px 9px;
  border-radius: 999px;
  background: rgba(52, 211, 153, 0.14);
  color: var(--green);
  border: 1px solid rgba(52, 211, 153, 0.3);
}

.subbar {
  background: #151721;
  border-bottom: 1px solid var(--border);
  padding: 0 28px;
  display: flex;
  gap: 20px;
  flex-shrink: 0;
}

.sub-tab {
  background: transparent;
  border: none;
  border-bottom: 2px solid transparent;
  color: var(--text-muted);
  padding: 12px 4px;
  font-size: 13.5px;
  cursor: pointer;
  transition: color 0.18s ease, border-color 0.18s ease;
}

.sub-tab:hover {
  color: #fff;
}

.sub-tab.active {
  color: #818cf8;
  border-bottom-color: var(--primary);
  font-weight: 600;
}

.content-scroll {
  flex: 1;
  overflow-y: auto;
  padding: 26px 34px 40px;
}

.toast-stack {
  position: fixed;
  right: 24px;
  bottom: 24px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  z-index: 200;
}

.toast-item {
  padding: 10px 16px;
  border-radius: 8px;
  font-size: 13px;
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.45);
  border: 1px solid var(--border-strong);
}

.toast-success {
  background: #112722;
  color: var(--green);
  border-color: rgba(52, 211, 153, 0.4);
}

.toast-error {
  background: #2b1419;
  color: var(--red);
  border-color: rgba(248, 113, 113, 0.4);
}

.toast-info {
  background: #171d36;
  color: #93c5fd;
  border-color: rgba(99, 102, 241, 0.4);
}
</style>
