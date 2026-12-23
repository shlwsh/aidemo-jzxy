<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type {
  CompareOperator,
  ConditionNode,
  LeafCondition,
  RoutingModel,
  RoutingRule,
  RuleAction,
  RuleFormPayload,
  RuleScope,
} from '@/types/routing';

const props = defineProps<{
  visible: boolean;
  editingRule: RoutingRule | null;
  models: readonly RoutingModel[];
}>();

const emit = defineEmits<{
  close: [];
  submit: [payload: RuleFormPayload];
}>();

const name = ref('');
const description = ref('');
const scope = ref<RuleScope>('global');
const teamId = ref('');
const userId = ref('');
const action = ref<RuleAction>('route');
const targetModel = ref('');
const rejectMessage = ref('');
const isActive = ref(true);

const condType = ref<LeafCondition['type']>('team_match');
const condOperator = ref<CompareOperator>('==');
const condField = ref('');
const condValue = ref('');
const useJsonMode = ref(false);
const rawConditionsJson = ref('');
const formError = ref('');

watch(
  () => [props.visible, props.editingRule] as const,
  () => {
    formError.value = '';
    const r = props.editingRule;
    if (r) {
      name.value = r.name;
      description.value = r.description ?? '';
      scope.value = r.scope;
      teamId.value = r.teamId ?? '';
      userId.value = r.userId ?? '';
      action.value = r.action;
      targetModel.value = r.targetModel ?? props.models[0]?.modelName ?? '';
      rejectMessage.value = r.rejectMessage ?? '';
      isActive.value = r.isActive;
      rawConditionsJson.value = JSON.stringify(r.conditions, null, 2);

      const c = r.conditions as ConditionNode;
      if (c && 'type' in c) {
        useJsonMode.value = false;
        condType.value = c.type;
        condOperator.value = c.operator ?? '==';
        condField.value = c.field ?? '';
        condValue.value = Array.isArray(c.value) ? c.value.join(',') : String(c.value);
      } else {
        useJsonMode.value = true;
      }
    } else {
      name.value = '';
      description.value = '';
      scope.value = 'global';
      teamId.value = '';
      userId.value = '';
      action.value = 'route';
      targetModel.value = props.models[0]?.modelName ?? 'claude-sonnet-4-20250514';
      rejectMessage.value = '请求触发安全策略被拦截';
      isActive.value = true;
      condType.value = 'keyword_match';
      condOperator.value = 'contains';
      condField.value = '';
      condValue.value = '';
      useJsonMode.value = false;
      rawConditionsJson.value = JSON.stringify(
        { type: 'keyword_match', operator: 'contains', value: '紧急' },
        null,
        2,
      );
    }
  },
  { immediate: true },
);

const modalTitle = computed(() => (props.editingRule ? '编辑路由规则' : '新建路由规则'));

function handleSave(): void {
  formError.value = '';
  if (!name.value.trim()) {
    formError.value = '请输入规则名称';
    return;
  }
  if (scope.value === 'team' && !teamId.value.trim()) {
    formError.value = '团队级规则必须填写团队标识';
    return;
  }
  if (scope.value === 'user' && !userId.value.trim()) {
    formError.value = '用户级规则必须填写用户标识';
    return;
  }
  if (action.value === 'route' && !targetModel.value.trim()) {
    formError.value = '动作为 route 时必须选择目标模型';
    return;
  }

  let conditions: ConditionNode;
  if (useJsonMode.value) {
    try {
      conditions = JSON.parse(rawConditionsJson.value) as ConditionNode;
    } catch {
      formError.value = '条件 JSON 格式不合法';
      return;
    }
  } else {
    if (!condValue.value.trim()) {
      formError.value = '请填写条件匹配值';
      return;
    }
    const isNumeric = condType.value === 'token_estimate' || condType.value === 'cost_threshold';
    const parsedVal: string | number = isNumeric ? Number(condValue.value) : condValue.value.trim();
    if (isNumeric && Number.isNaN(parsedVal)) {
      formError.value = '数值条件必须输入合法数字';
      return;
    }
    conditions = {
      type: condType.value,
      operator: condOperator.value,
      ...(condType.value === 'header_match' && condField.value.trim()
        ? { field: condField.value.trim().toLowerCase() }
        : {}),
      value: parsedVal,
    };
  }

  emit('submit', {
    name: name.value.trim(),
    description: description.value.trim() || null,
    action: action.value,
    targetModel: action.value === 'route' ? targetModel.value : null,
    rejectMessage: action.value === 'reject' ? rejectMessage.value.trim() || '请求被拦截' : null,
    conditions,
    teamId: scope.value === 'team' ? teamId.value.trim() : null,
    userId: scope.value === 'user' ? userId.value.trim() : null,
    isActive: isActive.value,
  });
}
</script>

<template>
  <div v-if="visible" class="modal-backdrop" @click.self="emit('close')">
    <div class="modal-box" role="dialog" :aria-label="modalTitle">
      <div class="modal-head">
        <h3>{{ modalTitle }}</h3>
        <button type="button" class="close-btn" @click="emit('close')">✕</button>
      </div>

      <div class="modal-body">
        <div v-if="formError" class="error-banner">{{ formError }}</div>

        <div class="form-row">
          <label class="field-label">规则名称 *</label>
          <input
            v-model="name"
            class="text-input"
            placeholder="例如：代码任务优先路由"
            data-testid="rule-name-input"
          />
        </div>

        <div class="form-row">
          <label class="field-label">规则描述</label>
          <input v-model="description" class="text-input" placeholder="可选说明" />
        </div>

        <div class="two-col">
          <div class="form-row">
            <label class="field-label">适用范围</label>
            <select v-model="scope" class="text-input">
              <option value="global">全局</option>
              <option value="team">团队级</option>
              <option value="user">用户级</option>
            </select>
          </div>

          <div v-if="scope === 'team'" class="form-row">
            <label class="field-label">团队标识 *</label>
            <input v-model="teamId" class="text-input" placeholder="如：VIP客户部" />
          </div>
          <div v-else-if="scope === 'user'" class="form-row">
            <label class="field-label">用户标识 *</label>
            <input v-model="userId" class="text-input" placeholder="如：user-1001" />
          </div>
          <div v-else class="form-row">
            <label class="field-label">启用状态</label>
            <label class="switch-inline">
              <input v-model="isActive" type="checkbox" />
              <span>{{ isActive ? '创建后立即启用' : '创建后暂不启用' }}</span>
            </label>
          </div>
        </div>

        <div class="two-col">
          <div class="form-row">
            <label class="field-label">命中动作 *</label>
            <select v-model="action" class="text-input" data-testid="rule-action-select">
              <option value="route">route（路由到指定模型）</option>
              <option value="reject">reject（安全拒答）</option>
              <option value="fallback">fallback（走三层容灾）</option>
              <option value="cache_only">cache_only（仅命中缓存）</option>
            </select>
          </div>

          <div v-if="action === 'route'" class="form-row">
            <label class="field-label">目标模型 *</label>
            <select v-model="targetModel" class="text-input" data-testid="rule-model-select">
              <option v-for="m in models" :key="m.modelName" :value="m.modelName">
                {{ m.modelName }} ({{ m.providerName }})
              </option>
            </select>
          </div>

          <div v-if="action === 'reject'" class="form-row">
            <label class="field-label">拒答文案</label>
            <input v-model="rejectMessage" class="text-input" placeholder="安全拦截提示" />
          </div>
        </div>

        <div class="cond-box">
          <div class="cond-head">
            <span class="field-label">匹配条件配置</span>
            <label class="switch-inline small">
              <input v-model="useJsonMode" type="checkbox" />
              <span>高级 JSONB 条件树模式（支持 AND/OR/NOT 3 层嵌套）</span>
            </label>
          </div>

          <template v-if="!useJsonMode">
            <div class="three-col">
              <select v-model="condType" class="text-input" data-testid="rule-cond-type">
                <option value="team_match">team_match（团队匹配）</option>
                <option value="user_match">user_match（用户匹配）</option>
                <option value="header_match">header_match（请求头）</option>
                <option value="token_estimate">token_estimate（Token估算）</option>
                <option value="sensitivity_level">sensitivity_level（敏感级别）</option>
                <option value="cost_threshold">cost_threshold（费用阈值）</option>
                <option value="time_window">time_window（时间窗口）</option>
                <option value="geo_match">geo_match（地区码）</option>
                <option value="keyword_match">keyword_match（关键词）</option>
                <option value="regex_match">regex_match（预编译正则）</option>
              </select>

              <select v-model="condOperator" class="text-input">
                <option value="==">==</option>
                <option value="!=">!=</option>
                <option value=">">&gt;</option>
                <option value=">=">&gt;=</option>
                <option value="<">&lt;</option>
                <option value="<=">&lt;=</option>
                <option value="contains">contains</option>
                <option value="regex">regex</option>
              </select>

              <input
                v-model="condValue"
                class="text-input"
                placeholder="匹配值，如：128000 / JP / 紧急"
                data-testid="rule-cond-value"
              />
            </div>

            <div v-if="condType === 'header_match'" class="form-row" style="margin-top: 10px">
              <input
                v-model="condField"
                class="text-input"
                placeholder="请求头名称，例如：x-require-json"
              />
            </div>
          </template>

          <textarea
            v-else
            v-model="rawConditionsJson"
            class="json-area mono"
            rows="6"
          />
        </div>
      </div>

      <div class="modal-foot">
        <button type="button" class="btn-secondary" @click="emit('close')">取消</button>
        <button
          type="button"
          class="btn-primary"
          data-testid="rule-submit-btn"
          @click="handleSave"
        >
          保存规则
        </button>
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
  width: 640px;
  max-width: 94vw;
  background: var(--bg-card);
  border: 1px solid var(--border-strong);
  border-radius: 14px;
  overflow: hidden;
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.55);
}

.modal-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 16px 22px;
  border-bottom: 1px solid var(--border);
}

.modal-head h3 {
  font-size: 16px;
  color: #fff;
}

.close-btn {
  background: transparent;
  border: none;
  color: var(--text-muted);
  font-size: 16px;
  cursor: pointer;
}

.modal-body {
  padding: 18px 22px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  max-height: 72vh;
  overflow-y: auto;
}

.error-banner {
  padding: 9px 12px;
  border-radius: 8px;
  background: rgba(248, 113, 113, 0.14);
  border: 1px solid rgba(248, 113, 113, 0.35);
  color: var(--red);
  font-size: 12.5px;
}

.form-row {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.field-label {
  font-size: 12.5px;
  color: #cbd5e1;
}

.text-input {
  width: 100%;
  background: var(--bg-input);
  border: 1px solid var(--border-strong);
  color: var(--text-main);
  padding: 8px 11px;
  border-radius: 8px;
  font-size: 13px;
}

.two-col {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
}

.three-col {
  display: grid;
  grid-template-columns: 1.4fr 0.7fr 1.3fr;
  gap: 10px;
}

.cond-box {
  background: #131520;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 14px;
}

.cond-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 10px;
}

.switch-inline {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--text-muted);
  cursor: pointer;
}

.switch-inline.small {
  font-size: 12px;
}

.json-area {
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
  padding: 14px 22px;
  border-top: 1px solid var(--border);
  background: #141620;
}
</style>
