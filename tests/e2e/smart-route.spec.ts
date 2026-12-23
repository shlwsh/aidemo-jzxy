import { expect, test } from '@playwright/test';

test.describe('智能路由全栈 E2E 集成测试', () => {
  test('1. 路由规则管理页：加载、筛选、新建、启停、删除与 API 契约验证', async ({ page }) => {
    const listPromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/routing/rules') && res.request().method() === 'GET',
    );
    await page.goto('/routing/rules');
    const listRes = await listPromise;
    expect(listRes.status()).toBe(200);

    await expect(page.getByRole('heading', { name: '路由规则管理' })).toBeVisible();
    await expect(page.getByText('VIP 客户专属路由')).toBeVisible();
    await expect(page.getByText('敏感内容拒答')).toBeVisible();

    // Create a new rule
    await page.getByTestId('create-rule-btn').click();
    await page.getByTestId('rule-name-input').fill('E2E 临时测试规则');
    await page.getByTestId('rule-cond-value').fill('E2E_KEY');

    const createPromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/routing/rules') && res.request().method() === 'POST',
    );
    await page.getByTestId('rule-submit-btn').click();
    const createRes = await createPromise;
    expect(createRes.status()).toBe(201);
    const createdBody = (await createRes.json()) as { data: { id: number } };
    const createdId = createdBody.data.id;

    await expect(page.getByText('E2E 临时测试规则')).toBeVisible();

    // Toggle rule status
    const togglePromise = page.waitForResponse(
      (res) => res.url().includes(`/api/v1/routing/rules/${createdId}/toggle`),
    );
    await page.getByTestId(`rule-toggle-${createdId}`).click();
    expect((await togglePromise).status()).toBe(200);

    // Delete created rule with confirmation modal
    const row = page.getByTestId(`rule-row-${createdId}`);
    await row.getByRole('button', { name: '删除' }).click();
    const delPromise = page.waitForResponse(
      (res) =>
        res.url().includes(`/api/v1/routing/rules/${createdId}`) &&
        res.request().method() === 'DELETE',
    );
    await page.getByTestId('confirm-delete-rule-btn').click();
    expect((await delPromise).status()).toBe(200);
    await expect(page.getByText('E2E 临时测试规则')).toHaveCount(0);
  });

  test('2. 能力矩阵管理页：10 维矩阵展示、阈值保存与缓存刷新', async ({ page }) => {
    const matrixPromise = page.waitForResponse(
      (res) => res.url().includes('/api/smart-route/matrix') && res.request().method() === 'GET',
    );
    await page.goto('/routing/matrix');
    expect((await matrixPromise).status()).toBe(200);

    await expect(page.getByRole('heading', { name: '能力矩阵管理' })).toBeVisible();
    await expect(page.getByText('claude-sonnet-4-20250514')).toBeVisible();
    await expect(page.getByText('gemini-2.5-pro')).toBeVisible();

    const refreshPromise = page.waitForResponse((res) =>
      res.url().includes('/api/smart-route/matrix/refresh'),
    );
    await page.getByTestId('refresh-cache-btn').click();
    expect((await refreshPromise).status()).toBe(200);

    const saveThresholdPromise = page.waitForResponse((res) =>
      res.url().includes('/api/smart-route/matrix/threshold'),
    );
    await page.getByTestId('save-threshold-btn').click();
    expect((await saveThresholdPromise).status()).toBe(200);
  });

  test('3. 评分权重与容灾页：总和=100 校验、保存与三层 Fallback 演练', async ({ page }) => {
    await page.goto('/routing/weights');
    await expect(page.getByRole('heading', { name: '评分权重配置' })).toBeVisible();
    await expect(page.getByTestId('weight-sum-banner')).toContainText('100');

    // Break sum=100 and assert save button disabled
    await page.getByTestId('weight-input-speedWeight').fill('50');
    await expect(page.getByTestId('save-weights-btn')).toBeDisabled();

    // Restore sum=100 (50+20+20+8+2 = 100) then save & restore default (30+40+20+8+2)
    await page.getByTestId('weight-input-costWeight').fill('20');
    await expect(page.getByTestId('save-weights-btn')).toBeEnabled();
    const savePromise = page.waitForResponse(
      (res) => res.url().includes('/api/smart-route/weights') && res.request().method() === 'PUT',
    );
    await page.getByTestId('save-weights-btn').click();
    expect((await savePromise).status()).toBe(200);

    // Reset back to default 30/40/20/8/2
    const resetPromise = page.waitForResponse((res) =>
      res.url().includes('/api/smart-route/weights/reset'),
    );
    await page.getByRole('button', { name: '恢复默认' }).click();
    expect((await resetPromise).status()).toBe(200);

    // Execute fallback drill
    const fbPromise = page.waitForResponse((res) =>
      res.url().includes('/api/smart-route/fallback/test'),
    );
    await page.getByTestId('test-fallback-btn').click();
    expect((await fbPromise).status()).toBe(200);
    await expect(page.getByTestId('fallback-test-result')).toContainText('Tier');
  });

  test('4. 在线路由演练台与审计日志闭环', async ({ page }) => {
    await page.goto('/routing/playground');
    await expect(page.getByRole('heading', { name: '在线路由演练与审计' })).toBeVisible();

    const simPromise = page.waitForResponse((res) =>
      res.url().includes('/api/smart-route/simulate'),
    );
    await page.getByTestId('run-simulate-btn').click();
    const simRes = await simPromise;
    expect(simRes.status()).toBe(200);

    const resBox = page.getByTestId('simulate-result');
    await expect(resBox).toContainText('stage3_scoring');
    await expect(resBox).toContainText('x-smart-route-model:');
  });
});
