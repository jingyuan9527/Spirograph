import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test('falls back to a decodable VP9/Opus WebM when MP4 is unavailable', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'desktop encoder check only')
  test.setTimeout(120_000)
  await page.addInitScript(() => {
    const nativeIsConfigSupported = VideoEncoder.isConfigSupported.bind(VideoEncoder)
    VideoEncoder.isConfigSupported = async (config: VideoEncoderConfig) => {
      if (config.codec.startsWith('avc1')) {
        return { supported: false, config }
      }
      return nativeIsConfigSupported(config)
    }
  })
  await page.goto('/')
  await page.locator('[data-testid=param-panel]:visible [data-testid=video-export-open]').click()
  await expect(page.getByText('WebM / VP9 + Opus')).toBeVisible()
  await page.getByRole('button', { name: '720p' }).click()
  await page.getByRole('button', { name: '6 秒' }).click()
  const downloadPromise = page.waitForEvent('download', { timeout: 110_000 })
  await page.locator('[data-testid=video-export]').click()
  const download = await downloadPromise
  const path = await download.path()
  expect(path).toBeTruthy()
  await download.saveAs(testInfo.outputPath('demo-6s.webm'))
  const bytes = await readFile(path!)
  expect(bytes.subarray(0, 4)).toEqual(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))
  expect(download.suggestedFilename()).toMatch(/\.webm$/)
  console.info('[video-webm-e2e]', {
    filename: download.suggestedFilename(),
    bytes: bytes.byteLength,
  })
})
