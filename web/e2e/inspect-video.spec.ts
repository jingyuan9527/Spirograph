import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test('generated video decodes in chromium', async ({ page }, testInfo) => {
  test.skip(!process.env.INSPECT_VIDEO, 'set INSPECT_VIDEO=1 after exporting the demo clip')
  const format = process.env.INSPECT_FORMAT === 'webm' ? 'webm' : 'mp4'
  const inputPath = process.env.INSPECT_PATH || `../artifacts/demo-6s.${format}`
  const bytes = await readFile(inputPath)
  const dataUrl = `data:video/${format};base64,${bytes.toString('base64')}`
  const info = await page.evaluate(async (src) => {
    const video = document.createElement('video')
    video.muted = true
    video.src = src
    video.preload = 'auto'
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve()
      video.onerror = () => reject(new Error('video decode failed'))
    })
    await new Promise<void>((resolve) => {
      video.onseeked = () => resolve()
      video.currentTime = Math.min(4.4, video.duration - 0.1)
    })
    const canvas = document.createElement('canvas')
    canvas.width = 270
    canvas.height = 480
    const ctx = canvas.getContext('2d')
    ctx?.drawImage(video, 0, 0, canvas.width, canvas.height)
    const pixels = ctx?.getImageData(0, 0, canvas.width, canvas.height).data
    let bright = 0
    let minX = canvas.width
    let maxX = 0
    let minY = canvas.height
    let maxY = 0
    if (pixels) {
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i] + pixels[i + 1] + pixels[i + 2] > 110) {
          bright++
          const x = (i / 4) % canvas.width
          const y = Math.floor(i / 4 / canvas.width)
          if (x < minX) minX = x
          if (x > maxX) maxX = x
          if (y < minY) minY = y
          if (y > maxY) maxY = y
        }
      }
    }
    return {
      width: video.videoWidth,
      height: video.videoHeight,
      duration: video.duration,
      readyState: video.readyState,
      bright,
      bbox: { minX, maxX, minY, maxY },
      checkWidth: canvas.width,
      checkHeight: canvas.height,
      png: canvas.toDataURL('image/png'),
    }
  }, dataUrl)
  expect(info.width).toBe(format === 'webm' ? 720 : 1080)
  expect(info.height).toBe(format === 'webm' ? 1280 : 1920)
  expect(info.duration).toBeGreaterThan(5.8)
  // 线稿成片不能按像素面积衡量主体大小；改为检查亮像素包围盒占据画面宽度的比例。
  // Chromium 检查画面按 270×480 采样，先按检查画面归一化，避免误用成片像素宽度。
  const bboxWidth = (info.bbox.maxX - info.bbox.minX) / info.checkWidth
  const audio = await page.evaluate(async (src) => {
    const response = await fetch(src)
    const buffer = await response.arrayBuffer()
    const ctx = new AudioContext()
    try {
      const decoded = await ctx.decodeAudioData(buffer)
      const channel = decoded.getChannelData(0)
      let peak = 0
      let energy = 0
      for (let i = 0; i < channel.length; i++) {
        const abs = Math.abs(channel[i])
        if (abs > peak) peak = abs
        energy += channel[i] * channel[i]
      }
      // 每拍起始附近能量应显著高于整段平均能量，验证节拍音轨不是静音或均匀噪声。
      const beatSamples = Math.round(decoded.sampleRate * 0.5)
      const beatEnergy: number[] = []
      for (let start = 0; start + beatSamples <= channel.length; start += beatSamples) {
        let sum = 0
        for (let i = start; i < start + beatSamples; i++) sum += channel[i] * channel[i]
        beatEnergy.push(Math.sqrt(sum / beatSamples))
      }
      const total = decoded.duration
      return {
        channels: decoded.numberOfChannels,
        sampleRate: decoded.sampleRate,
        duration: total,
        peak,
        rms: Math.sqrt(energy / Math.max(1, channel.length)),
        beatEnergy,
      }
    } finally {
      await ctx.close()
    }
  }, dataUrl)
  expect(audio.channels).toBeGreaterThan(0)
  expect(audio.peak).toBeGreaterThan(0.01)
  expect(audio.rms).toBeGreaterThan(0.001)
  expect(audio.duration).toBeGreaterThan(5.8)
  const loudBeats = audio.beatEnergy.filter((value) => value > audio.rms * 1.6).length
  expect(loudBeats).toBeGreaterThan(2)
  const png = info.png.replace(/^data:image\/png;base64,/, '')
  const outputPath = testInfo.outputPath(`demo-frame-4s-${format}.png`)
  await import('node:fs/promises').then((fs) => fs.writeFile(outputPath, Buffer.from(png, 'base64')))
  console.info('[video-inspect]', {
    format,
    width: info.width,
    height: info.height,
    duration: info.duration,
    bright: info.bright,
    bbox: info.bbox,
    bboxWidth,
    bboxWidthFullSizePx: Math.round(bboxWidth * info.width),
    audio,
  })
  expect(bboxWidth).toBeGreaterThan(0.4)
})
