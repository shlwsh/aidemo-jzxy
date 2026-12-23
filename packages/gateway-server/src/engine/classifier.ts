import type { ClassifierConfig, RoutingRequestContext } from '@aidemo/shared';
import { extractPromptText } from './stage1.js';

export const DEFAULT_CLASSIFIER_CONFIG: ClassifierConfig = {
  longDocTokenThreshold: 32000,
  chineseRatioThreshold: 0.3,
  codingKeywords: [
    'code',
    'typescript',
    'javascript',
    'python',
    'sql',
    'bug',
    'refactor',
    'function',
    '算法',
    '代码',
    '重构',
    '报错',
    '编译',
  ],
  reasoningKeywords: [
    'prove',
    'analyze',
    'architecture',
    'step by step',
    '推理',
    '论证',
    '方案设计',
    '权衡',
    '根因分析',
  ],
  mathKeywords: [
    'equation',
    'integral',
    'matrix',
    'probability',
    '微积分',
    '矩阵',
    '概率',
    '方程',
  ],
};

function computeChineseRatio(text: string): number {
  const trimmed = text.replace(/\s+/g, '');
  if (trimmed.length === 0) return 0;
  const matches = trimmed.match(/[\u4e00-\u9fff]/g);
  return (matches?.length ?? 0) / trimmed.length;
}

export function classifyTaskCapabilities(
  ctx: RoutingRequestContext,
  config: ClassifierConfig = DEFAULT_CLASSIFIER_CONFIG,
): readonly string[] {
  const tags = new Set<string>();
  const promptText = extractPromptText(ctx);
  const lower = promptText.toLowerCase();

  for (const msg of ctx.messages) {
    if (Array.isArray(msg.content)) {
      for (const block of msg.content) {
        if (block.type.includes('image') || block.type === 'vision') {
          tags.add('vision');
        }
        if (block.type.includes('audio')) {
          tags.add('audio');
        }
      }
    }
  }

  if (ctx.hasTools) {
    tags.add('function_calling');
  }
  if (ctx.requireJson) {
    tags.add('structured_output');
  }

  if (
    lower.includes('```') ||
    config.codingKeywords.some((kw) => lower.includes(kw.toLowerCase()))
  ) {
    tags.add('coding');
  }

  if (config.reasoningKeywords.some((kw) => lower.includes(kw.toLowerCase()))) {
    tags.add('reasoning');
  }

  if (config.mathKeywords.some((kw) => lower.includes(kw.toLowerCase()))) {
    tags.add('reasoning');
  }

  if (ctx.estimatedTokens >= config.longDocTokenThreshold) {
    tags.add('long_doc');
  }

  if (computeChineseRatio(promptText) >= config.chineseRatioThreshold) {
    tags.add('chinese_optimization');
  }

  if (tags.size === 0) {
    tags.add('chat');
  }

  return Array.from(tags);
}
