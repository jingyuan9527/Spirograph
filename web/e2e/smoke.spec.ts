import { expect, test, type Page } from '@playwright/test'

async function openTab(page: Page, tab: 'presets' | 'params'): Promise<void> {
  const button = page.locator(`[data-testid=mobile-tab-${tab}]`)
  if (await button.isVisible()) await button.click()
}

async function canvasInk(page: Page): Promise<number> {
  return page.evaluate(() => {
    const canvas = document.querySelector('canvas') as HTMLCanvasElement | null
    if (!canvas) return 0
    const ctx = canvas.getContext('2d')
    if (!ctx) return 0
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data
    let count = 0
    for (let i = 3; i < data.length; i += 4) if (data[i] > 0) count++
    return count
  })
}

test('默认齿轮在画布上绘制', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('[data-testid=gear-name]')).not.toHaveText('未选择齿轮')
  await expect.poll(() => canvasInk(page)).toBeGreaterThan(1000)
})

test('切换预设、外切模式与主题', async ({ page }) => {
  await page.goto('/')
  await openTab(page, 'presets')
  const rows = page.locator('[data-testid=preset-row]:visible')
  await expect(rows).toHaveCount(60)
  const second = rows.nth(1)
  const name = (await second.locator('span.block.truncate').first().textContent())?.trim() ?? ''
  await second.click()
  await expect(page.locator('[data-testid=gear-name]')).toHaveText(name)

  await openTab(page, 'params')
  const panel = page.locator('[data-testid=param-panel]:visible')
  await panel.locator('[data-testid=mode-outer]').click()
  await expect(panel.locator('p').first()).toContainText('外切')

  const before = await page.evaluate(() => document.documentElement.dataset.theme)
  await page.getByTitle('切换深色/亮色主题').click()
  const after = await page.evaluate(() => document.documentElement.dataset.theme)
  expect(after).not.toBe(before)
})

test('分享链接可在新页面预览', async ({ page, context }) => {
  await page.goto('/')
  await openTab(page, 'params')
  const panel = page.locator('[data-testid=param-panel]:visible')
  await panel.locator('[data-testid=share]').click()
  const url = await page.locator('#share-url').inputValue()
  expect(url).toContain('#g=')
  const name = await page.locator('[data-testid=gear-name]').textContent()

  const viewer = await context.newPage()
  await viewer.goto(url)
  await expect(viewer.locator('[data-testid=gear-name]')).toHaveText(name ?? '')
  await expect(viewer.getByText('分享预览', { exact: true })).toBeVisible()
})

test('保存齿轮并刷新后仍在', async ({ page }) => {
  await page.goto('/')
  await openTab(page, 'params')
  const panel = page.locator('[data-testid=param-panel]:visible')
  await panel.locator('[data-testid=mode-outer]').click()
  await panel.locator('[data-testid=save]').click()
  await page.locator('[data-testid=prompt-input]').fill('冒烟测试齿轮')
  await page.getByRole('button', { name: '确定' }).click()
  await expect(panel.locator('.chip').first()).toHaveText('已保存')

  await page.reload()
  await expect(page.locator('[data-testid=gear-name]')).toHaveText('冒烟测试齿轮')
  await openTab(page, 'presets')
  await page.locator('button:visible').filter({ hasText: '我的齿轮' }).click()
  await page.locator('[data-testid=mine-row]:visible').first().waitFor()
})

test('移动端无横向滚动且 Tab 可用', async ({ page }) => {
  await page.goto('/')
  const layout = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    canvasHeight: document.querySelector('canvas')?.getBoundingClientRect().height ?? 0,
  }))
  expect(layout.scrollWidth).toBeLessThanOrEqual(layout.clientWidth)
  expect(layout.canvasHeight).toBeGreaterThan(200)

  const mobileTab = page.locator('[data-testid=mobile-tab-presets]')
  if (await mobileTab.isVisible()) {
    await mobileTab.click()
    await expect(page.locator('[data-testid=preset-row]:visible').first()).toBeVisible()
    await page.locator('[data-testid=mobile-tab-params]').click()
    await expect(page.locator('[data-testid=param-panel]:visible')).toBeVisible()
  }
})

test('节奏视频工作台可打开预览并显示编码能力', async ({ page }) => {
  await page.goto('/')
  await openTab(page, 'params')
  const panel = page.locator('[data-testid=param-panel]:visible')
  await panel.locator('[data-testid=video-export-open]').click()
  await expect(page.getByRole('heading', { name: '节奏视频' })).toBeVisible()
  await expect(page.locator('[data-testid=video-preview]')).toBeVisible()
  await expect(page.getByRole('button', { name: '导出视频' })).toBeVisible()
  const layout = await page.locator('.video-sheet').evaluate((el) => ({
    width: el.getBoundingClientRect().width,
    viewport: document.documentElement.clientWidth,
  }))
  expect(layout.width).toBeLessThanOrEqual(layout.viewport)
  const ink = await page.locator('[data-testid=video-preview]').evaluate((canvas: HTMLCanvasElement) => {
    const ctx = canvas.getContext('2d')
    if (!ctx) return 0
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data
    let count = 0
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] + data[i + 1] + data[i + 2] > 80) count++
    }
    return count
  })
  expect(ink).toBeGreaterThan(10_000)
  await page.getByRole('button', { name: '关闭', exact: true }).last().click()
  await expect(page.getByRole('heading', { name: '节奏视频' })).toBeHidden()
})
