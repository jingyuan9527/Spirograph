import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test('browser exports a deterministic short video', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'desktop encoder check only')
  test.setTimeout(120_000)
  await page.goto('/')
  await page.locator('[data-testid=param-panel]:visible [data-testid=video-export-open]').click()
  await page.getByRole('button', { name: '6 秒' }).click()
  const downloadPromise = page.waitForEvent('download', { timeout: 110_000 })
  await page.locator('[data-testid=video-export]').click()
  const download = await downloadPromise
  const path = await download.path()
  expect(path).toBeTruthy()
  await download.saveAs(testInfo.outputPath('demo-6s.mp4'))
  const bytes = await readFile(path!)
  expect(bytes.byteLength).toBeGreaterThan(100_000)
  expect(download.suggestedFilename()).toMatch(/\.(mp4|webm)$/)

  const format = download.suggestedFilename().endsWith('.webm') ? 'webm' : 'mp4'
  const container = bytes.toString('latin1')
  if (format === 'mp4') {
    expect(container.includes('ftyp')).toBe(true)
    expect(container.includes('moov')).toBe(true)
    expect(container.includes('avc1')).toBe(true)
    expect(container.includes('mp4a')).toBe(true)
  } else {
    expect(Array.from(bytes.subarray(0, 4))).toEqual([0x1a, 0x45, 0xdf, 0xa3])
  }

  const audio = await page.evaluate(async ({ b64, mime }) => {
    const raw = atob(b64)
    const data = new Uint8Array(raw.length)
    for (let i = 0; i < raw.length; i++) data[i] = raw.charCodeAt(i)
    const ctx = new AudioContext()
    try {
      const decoded = await ctx.decodeAudioData(data.buffer)
      const channel = decoded.getChannelData(0)
      let energy = 0
      let peak = 0
      for (let i = 0; i < channel.length; i++) {
        energy += channel[i] * channel[i]
        const abs = Math.abs(channel[i])
        if (abs > peak) peak = abs
      }
      return {
        mime,
        channels: decoded.numberOfChannels,
        sampleRate: decoded.sampleRate,
        duration: decoded.duration,
        peak,
        rms: Math.sqrt(energy / Math.max(1, channel.length)),
      }
    } finally {
      await ctx.close()
    }
  }, { b64: bytes.toString('base64'), mime: `video/${format}` })
  expect(audio.channels).toBeGreaterThan(0)
  expect(audio.sampleRate).toBe(48_000)
  expect(audio.duration).toBeGreaterThan(5.8)
  expect(audio.peak).toBeGreaterThan(0.01)
  expect(audio.rms).toBeGreaterThan(0.001)

  console.info('[video-e2e]', {
    filename: download.suggestedFilename(),
    bytes: bytes.byteLength,
    audio,
  })
})
