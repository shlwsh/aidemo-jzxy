<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { rulesApi } from '@/api/routing';
import RuleFormModal from '@/components/routing/RuleFormModal.vue';
import { useRoutingStore } from '@/stores/routing';
import type {
  ConditionNode,
  RoutingRule,
  RuleFormPayload,
  RuleScope,
} from '@/types/routing';

const store = useRoutingStore();

const rules = ref<RoutingRule[]>([]);
const total = ref(0);
const loading = ref(false);
const searchText = ref('');
const statusFilter = ref<'all' | 'active' | 'inactive'>('all');
const scopeFilter = ref<RuleScope | 'all'>('all');

const modalVisible = ref(false);
const editingRule = ref<RoutingRule | null>(null);
const deletingRule = ref<RoutingRule | null>(null);
const dragFromIndex = ref<number | null>(null);

const canDrag = computed(
  () => !searchText.value.trim() && statusFilter.value === 'all' && scopeFilter.value === 'all',
);

async function fetchRules(): Promise<void> {
  loading.value = true;
  try {
    const res = await rulesApi.list({
      search: searchText.value.trim() || undefined,
      isActive:
        statusFilter.value === 'active'
          ? true
          : statusFilter.value === 'inactive'
            ? false
            : undefined,
      scope: scopeFilter.value === 'all' ? undefined : scopeFilter.value,
      pageNo: 1,
      pageSize: 100,
    });
    rules.value = [...res.list];
    total.value = res.total;
  } catch (err: unknown) {
    store.pushToast(err instanceof Error ? err.message : '加载规则失败', 'error');
  } finally {
    loading.value = false;
  }
}

function summarizeConditions(node: ConditionNode | Record<string, unknown>): string[] {
  const c = node as ConditionNode;
  if (!c) return ['无条件'];
  if ('op' in c) {
    if (c.op === 'NOT') {
      return [`NOT(${summarizeConditions(c.child).join(' ')})`];
    }
    return c.children.flatMap((child) => summarizeConditions(child));
  }
  if ('type' in c) {
    const val = Array.isArray(c.value) ? c.value.join(',') : String(c.value);
    if (c.type === 'header_match' && c.field) {
      return [`header_match: ${c.field}=${val}`];
    }
    if (c.operator && c.operator !== '==') {
      return [`${c.type}: ${c.operator} ${val}`];
    }
    return [`${c.type}: ${val}`];
  }
  return [JSON.stringify(node)];
}

function scopeLabel(scope: RuleScope): string {
  if (scope === 'team') return '团队级';
  if (scope === 'user') return '用户级';
  return '全局';
}

function openCreate(): void {
  editingRule.value = null;
  modalVisible.value = true;
}

function openEdit(rule: RoutingRule): void {
  editingRule.value = rule;
  modalVisible.value = true;
}

async function handleSubmit(payload: RuleFormPayload): Promise<void> {
  try {
    if (editingRule.value) {
      await rulesApi.update(editingRule.value.id, payload);
      store.pushToast('路由规则已更新并热生效');
    } else {
      await rulesApi.create(payload);
      store.pushToast('路由规则已创建并热生效');
    }
    modalVisible.value = false;
    await fetchRules();
  } catch (err: unknown) {
    store.pushToast(err instanceof Error ? err.message : '保存失败', 'error');
  }
}

async function handleToggle(rule: RoutingRule): Promise<void> {
  try {
    const updated = await rulesApi.toggle(rule.id, !rule.isActive);
    const idx = rules.value.findIndex((r) => r.id === rule.id);
    if (idx !== -1) {
      rules.value[idx] = updated;
    }
    store.pushToast(`已${updated.isActive ? '启用' : '停用'}「${updated.name}」`);
  } catch (err: unknown) {
    store.pushToast(err instanceof Error ? err.message : '切换状态失败', 'error');
  }
}

async function confirmDelete(): Promise<void> {
  if (!deletingRule.value) return;
  try {
    await rulesApi.remove(deletingRule.value.id);
    store.pushToast(`已删除规则「${deletingRule.value.name}」`);
    deletingRule.value = null;
    await fetchRules();
  } catch (err: unknown) {
    store.pushToast(err instanceof Error ? err.message : '删除失败', 'error');
  }
}

function onDragStart(index: number): void {
  if (!canDrag.value) return;
  dragFromIndex.value = index;
}

async function onDrop(targetIndex: number): Promise<void> {
  if (!canDrag.value || dragFromIndex.value === null || dragFromIndex.value === targetIndex) {
    dragFromIndex.value = null;
    return;
  }
  const copy = [...rules.value];
  const [moved] = copy.splice(dragFromIndex.value, 1);
  if (!moved) return;
  copy.splice(targetIndex, 0, moved);
  dragFromIndex.value = null;
  rules.value = copy;

  try {
    await rulesApi.reorder(copy.map((r) => r.id));
    store.pushToast('规则优先级排序已更新并热生效');
    await fetchRules();
  } catch (err: unknown) {
    store.pushToast(err instanceof Error ? err.message : '排序保存失败', 'error');
    await fetchRules();
  }
}

async function movePriority(index: number, delta: -1 | 1): Promise<void> {
  const nextIndex = index + delta;
  if (!canDrag.value || nextIndex < 0 || nextIndex >= rules.value.length) return;
  dragFromIndex.value = index;
  await onDrop(nextIndex);
}

onMounted(async () => {
  if (store.models.length === 0) {
    await store.loadModels().catch(() => undefined);
  }
  await fetchRules();
});
</script>

<template>
  <section class="page-wrap">
    <div class="page-head">
      <div>
        <h1>路由规则管理</h1>
        <p class="subtitle">
          配置硬规则快速路径，按优先级从高到低逐条匹配。首条命中即终止，支持拖拽排序。
        </p>
      </div>
      <button type="button" class="btn-primary" data-testid="create-rule-btn" @click="openCreate">
        + 新建规则
      </button>
    </div>

    <div class="toolbar">
      <div class="filter-group">
        <input
          v-model="searchText"
          class="search-input"
          placeholder="搜索规则名称..."
          data-testid="rules-search-input"
          @input="fetchRules"
        />
        <button
          type="button"
          class="pill-btn"
          :class="{ active: statusFilter === 'all' }"
          @click="statusFilter = 'all'; fetchRules()"
        >
          全部
        </button>
        <button
          type="button"
          class="pill-btn"
          :class="{ active: statusFilter === 'active' }"
          @click="statusFilter = 'active'; fetchRules()"
        >
          启用
        </button>
        <button
          type="button"
          class="pill-btn"
          :class="{ active: statusFilter === 'inactive' }"
          @click="statusFilter = 'inactive'; fetchRules()"
        >
          停用
        </button>
      </div>

      <div class="filter-group">
        <button
          type="button"
          class="pill-btn"
          :class="{ active: scopeFilter === 'all' }"
          @click="scopeFilter = 'all'; fetchRules()"
        >
          全部范围
        </button>
        <button
          type="button"
          class="pill-btn"
          :class="{ active: scopeFilter === 'global' }"
          @click="scopeFilter = 'global'; fetchRules()"
        >
          全局
        </button>
        <button
          type="button"
          class="pill-btn"
          :class="{ active: scopeFilter === 'team' }"
          @click="scopeFilter = 'team'; fetchRules()"
        >
          团队级
        </button>
        <button
          type="button"
          class="pill-btn"
          :class="{ active: scopeFilter === 'user' }"
          @click="scopeFilter = 'user'; fetchRules()"
        >
          用户级
        </button>
      </div>
    </div>

    <div class="card-panel table-card">
      <table class="rules-table">
        <thead>
          <tr>
            <th>优先级</th>
            <th>规则名称</th>
            <th>适用范围</th>
            <th>条件摘要</th>
            <th>动作</th>
            <th>目标模型</th>
            <th>状态</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="loading && rules.length === 0">
            <td colspan="8" class="empty-cell">正在加载路由规则...</td>
          </tr>
          <tr v-else-if="rules.length === 0">
            <td colspan="8" class="empty-cell">暂无匹配的路由规则</td>
          </tr>
          <tr
            v-for="(rule, idx) in rules"
            :key="rule.id"
            :draggable="canDrag"
            class="rule-row"
            :data-testid="`rule-row-${rule.id}`"
            @dragstart="onDragStart(idx)"
            @dragover.prevent
            @drop="onDrop(idx)"
          >
            <td>
              <div class="prio-cell">
                <span class="drag-grip" :title="canDrag ? '拖拽排序' : '清空筛选后可排序'">⋮⋮</span>
                <span class="prio-num mono">{{ rule.priority }}</span>
                <div v-if="canDrag" class="move-arrows">
                  <button
                    type="button"
                    class="arrow-btn"
                    :disabled="idx === 0"
                    title="上移优先级"
                    @click="movePriority(idx, -1)"
                  >
                    ▲
                  </button>
                  <button
                    type="button"
                    class="arrow-btn"
                    :disabled="idx === rules.length - 1"
                    title="下移优先级"
                    @click="movePriority(idx, 1)"
                  >
                    ▼
                  </button>
                </div>
              </div>
            </td>
            <td>
              <div class="rule-name">{{ rule.name }}</div>
              <div v-if="rule.description" class="rule-desc">{{ rule.description }}</div>
            </td>
            <td>
              <span class="scope-badge" :class="`scope-${rule.scope}`">
                {{ scopeLabel(rule.scope) }}
              </span>
            </td>
            <td>
              <div class="cond-chips">
                <span
                  v-for="(chip, cIdx) in summarizeConditions(rule.conditions)"
                  :key="cIdx"
                  class="cond-chip mono"
                >
                  {{ chip }}
                </span>
              </div>
            </td>
            <td>
              <span class="action-badge mono" :class="`act-${rule.action}`">
                {{ rule.action }}
              </span>
            </td>
            <td class="mono model-cell">{{ rule.targetModel || '—' }}</td>
            <td>
              <button
                type="button"
                role="switch"
                :aria-checked="rule.isActive"
                class="switch-btn"
                :class="{ on: rule.isActive }"
                :data-testid="`rule-toggle-${rule.id}`"
                @click="handleToggle(rule)"
              >
                <span class="switch-knob" />
              </button>
            </td>
            <td>
              <div class="op-links">
                <button type="button" class="link-edit" @click="openEdit(rule)">编辑</button>
                <button type="button" class="link-del" @click="deletingRule = rule">删除</button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="card-panel footer-bar">
      <span>共 {{ total }} 条规则（上限 100 条）</span>
      <span class="pager-chip mono">第 1 页</span>
    </div>

    <RuleFormModal
      :visible="modalVisible"
      :editing-rule="editingRule"
      :models="store.models"
      @close="modalVisible = false"
      @submit="handleSubmit"
    />

    <div v-if="deletingRule" class="modal-backdrop" @click.self="deletingRule = null">
      <div class="confirm-box" role="alertdialog" aria-label="确认删除规则">
        <h3>确认删除路由规则</h3>
        <p>
          确定要删除规则「<strong>{{ deletingRule.name }}</strong>」吗？系统将采用逻辑删除并立即刷新内存缓存。
        </p>
        <div class="confirm-actions">
          <button type="button" class="btn-secondary" @click="deletingRule = null">取消</button>
          <button
            type="button"
            class="btn-danger"
            data-testid="confirm-delete-rule-btn"
            @click="confirmDelete"
          >
            确认删除
          </button>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.page-wrap {
  max-width: 1320px;
  margin: 0 auto;
}

.page-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  margin-bottom: 20px;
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

.toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  margin-bottom: 16px;
  flex-wrap: wrap;
}

.filter-group {
  display: flex;
  align-items: center;
  gap: 8px;
}

.search-input {
  width: 230px;
  background: #181a24;
  border: 1px solid var(--border-strong);
  color: var(--text-main);
  padding: 8px 12px;
  border-radius: 8px;
  font-size: 13px;
}

.pill-btn {
  padding: 7px 14px;
  border-radius: 8px;
  background: #1b1e2b;
  color: var(--text-muted);
  border: 1px solid var(--border);
  font-size: 13px;
  cursor: pointer;
}

.pill-btn.active {
  background: var(--primary);
  color: #fff;
  border-color: var(--primary);
}

.table-card {
  overflow-x: auto;
}

.rules-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.rules-table th {
  text-align: left;
  padding: 13px 15px;
  color: var(--text-muted);
  background: #1b1e2b;
  border-bottom: 1px solid var(--border);
  font-weight: 500;
}

.rules-table td {
  padding: 15px;
  border-bottom: 1px solid #222636;
  vertical-align: middle;
}

.rule-row:hover {
  background: rgba(99, 102, 241, 0.04);
}

.empty-cell {
  text-align: center;
  color: var(--text-muted);
  padding: 36px 0;
}

.prio-cell {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.drag-grip {
  color: var(--text-dim);
  cursor: grab;
  user-select: none;
}

.prio-num {
  width: 28px;
  height: 28px;
  border-radius: 6px;
  background: #232738;
  color: #fff;
  display: inline-grid;
  place-items: center;
  font-weight: 700;
}

.move-arrows {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.arrow-btn {
  background: transparent;
  border: none;
  color: var(--text-dim);
  font-size: 9px;
  cursor: pointer;
  line-height: 1;
}

.arrow-btn:hover:not(:disabled) {
  color: #fff;
}

.arrow-btn:disabled {
  opacity: 0.25;
  cursor: default;
}

.rule-name {
  font-weight: 600;
  color: #fff;
}

.rule-desc {
  font-size: 11.5px;
  color: var(--text-dim);
  margin-top: 3px;
}

.scope-badge {
  display: inline-block;
  padding: 3px 9px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 600;
}

.scope-global {
  background: rgba(99, 102, 241, 0.16);
  color: #818cf8;
}

.scope-team {
  background: rgba(245, 158, 11, 0.16);
  color: var(--amber);
}

.scope-user {
  background: rgba(16, 185, 129, 0.16);
  color: var(--green);
}

.cond-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.cond-chip {
  background: #212536;
  border: 1px solid var(--border-strong);
  color: #cbd5e1;
  padding: 3px 9px;
  border-radius: 6px;
  font-size: 12px;
}

.action-badge {
  display: inline-block;
  padding: 3px 9px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 600;
}

.act-route {
  background: rgba(99, 102, 241, 0.16);
  color: #818cf8;
}

.act-reject {
  background: rgba(248, 113, 113, 0.16);
  color: var(--red);
}

.act-fallback {
  background: rgba(251, 191, 36, 0.16);
  color: var(--amber);
}

.act-cache_only {
  background: rgba(52, 211, 153, 0.16);
  color: var(--green);
}

.model-cell {
  color: #818cf8;
  font-size: 12.5px;
}

.switch-btn {
  width: 40px;
  height: 22px;
  border-radius: 999px;
  border: none;
  background: #374151;
  position: relative;
  cursor: pointer;
  transition: background 0.18s ease;
}

.switch-btn.on {
  background: var(--primary);
}

.switch-knob {
  position: absolute;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: #fff;
  top: 3px;
  left: 3px;
  transition: transform 0.18s ease;
}

.switch-btn.on .switch-knob {
  transform: translateX(18px);
}

.op-links {
  display: flex;
  gap: 12px;
}

.link-edit,
.link-del {
  background: transparent;
  border: none;
  font-size: 13px;
  cursor: pointer;
}

.link-edit {
  color: #818cf8;
}

.link-del {
  color: var(--red);
}

.footer-bar {
  margin-top: 14px;
  padding: 13px 18px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 13px;
  color: var(--text-muted);
}

.pager-chip {
  padding: 4px 10px;
  border-radius: 6px;
  background: var(--primary);
  color: #fff;
  font-size: 12px;
}

.modal-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(6, 8, 14, 0.72);
  display: grid;
  place-items: center;
  z-index: 160;
}

.confirm-box {
  width: 420px;
  max-width: 92vw;
  background: var(--bg-card);
  border: 1px solid var(--border-strong);
  border-radius: 12px;
  padding: 20px 22px;
}

.confirm-box h3 {
  color: #fff;
  font-size: 16px;
  margin-bottom: 10px;
}

.confirm-box p {
  font-size: 13px;
  color: var(--text-muted);
  line-height: 1.6;
  margin-bottom: 18px;
}

.confirm-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}
</style>
