import { defineStore } from 'pinia';
import { ref } from 'vue';
import { systemApi } from '@/api/routing';
import type { RoutingModel } from '@/types/routing';

export interface ToastItem {
  readonly id: number;
  readonly type: 'success' | 'error' | 'info';
  readonly message: string;
}

export const useRoutingStore = defineStore('routing', () => {
  const models = ref<RoutingModel[]>([]);
  const toasts = ref<ToastItem[]>([]);
  let nextToastId = 1;

  async function loadModels(): Promise<void> {
    models.value = await systemApi.getModels();
  }

  function pushToast(message: string, type: 'success' | 'error' | 'info' = 'success'): void {
    const id = nextToastId++;
    toasts.value.push({ id, type, message });
    setTimeout(() => {
      toasts.value = toasts.value.filter((t) => t.id !== id);
    }, 3200);
  }

  return {
    models,
    toasts,
    loadModels,
    pushToast,
  };
});
