import { test } from '@playwright/test'

test.skip(!process.env.CAPTURE_VISUALS, 'set CAPTURE_VISUALS=1 to refresh visual artifacts')
const outputDir = process.env.CAPTURE_DIR || 'test-results/visual-captures'

test('capture desktop workbench', async ({ page, isMobile }) => {
  test.skip(isMobile, 'desktop capture only')
  await page.goto('/')
  await page.waitForTimeout(900)
  await page.screenshot({ path: outputDir + '/desktop-workbench.png' })
})

test('capture desktop video dialog', async ({ page, isMobile }) => {
  test.skip(isMobile, 'desktop capture only')
  await page.goto('/')
  await page.locator('[data-testid=param-panel]:visible [data-testid=video-export-open]').click()
  await page.waitForTimeout(700)
  await page.screenshot({ path: outputDir + '/desktop-video-dialog.png' })
})

test('capture mobile video dialog', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'mobile capture only')
  await page.goto('/')
  await page.locator('[data-testid=mobile-tab-params]').click()
  await page.locator('[data-testid=param-panel]:visible [data-testid=video-export-open]').click()
  await page.waitForTimeout(700)
  await page.screenshot({ path: outputDir + '/mobile-video-dialog.png' })
})
