import { createRouter, createWebHistory } from 'vue-router';
import RulesView from '@/views/routing/RulesView.vue';
import MatrixView from '@/views/routing/MatrixView.vue';
import WeightsView from '@/views/routing/WeightsView.vue';
import PlaygroundView from '@/views/routing/PlaygroundView.vue';

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', redirect: '/routing/rules' },
    { path: '/routing/rules', name: 'routing-rules', component: RulesView },
    { path: '/routing/matrix', name: 'routing-matrix', component: MatrixView },
    { path: '/routing/weights', name: 'routing-weights', component: WeightsView },
    { path: '/routing/playground', name: 'routing-playground', component: PlaygroundView },
  ],
});
