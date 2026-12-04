// 开发期预设生成器：枚举齿比 → 过滤 → 输出 shared/gears/*.json。
// 运行：node scripts/gen-presets.mjs
import { mkdir, writeFile, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outDir = path.join(root, 'shared', 'gears')

const gcd = (a, b) => (b === 0 ? a : gcd(b, a % b))
const lobesOf = (mode, R, r) => (mode === 'inner' ? R / gcd(R, r) : (R + r) / gcd(R, r))
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))

function innerRatio(L, m, targetBase = 110) {
  let k = Math.max(1, Math.round(targetBase / L))
  k = Math.max(k, Math.ceil(4 / m))
  while (k * L > 240 || k * m > 240) k--
  return { R: k * L, r: k * m }
}

function outerRatio(L, a, b, targetBase = 92) {
  let k = Math.max(1, Math.round(targetBase / a))
  k = Math.max(k, Math.ceil(4 / b), Math.ceil(12 / a))
  while (k * a > 240 || k * b > 240) k--
  return { R: k * a, r: k * b }
}

const categories = {
  rose: {
    label: '经典玫瑰',
    names: ['绯红玫瑰', '青蓝玫瑰', '暮金玫瑰', '晨露玫瑰', '紫罗兰玫瑰', '珊瑚玫瑰', '霜白玫瑰', '琥珀玫瑰', '雾青玫瑰', '石榴玫瑰'],
    colors: ['#22d3ee', '#f472b6', '#fbbf24', '#a78bfa', '#34d399', '#fb7185', '#e879f9', '#38bdf8', '#f97316', '#facc15'],
    rows: [
      ['inner', 5, 3], ['inner', 7, 3], ['inner', 8, 3], ['inner', 9, 4], ['inner', 12, 5],
      ['inner', 16, 7], ['inner', 20, 9], ['inner', 24, 11], ['inner', 32, 15], ['inner', 40, 19],
    ],
    d: [0.44, 0.52, 0.6, 0.5, 0.58, 0.48, 0.55, 0.62, 0.5, 0.57],
    width: [1.8, 1.8, 1.7, 1.9, 1.8, 1.6, 1.7, 1.6, 1.5, 1.5],
    speed: 1,
  },
  star: {
    label: '星形尖角',
    names: ['琥珀星芒', '铂金星芒', '寒光星芒', '烈焰星芒', '霜银星芒', '极夜星芒', '流光星芒', '青焰星芒', '星尘星芒', '暗金星芒'],
    colors: ['#fbbf24', '#f59e0b', '#fcd34d', '#fb923c', '#eab308', '#fde68a', '#f97316', '#facc15', '#fef08a', '#ea580c'],
    rows: [
      ['inner', 5, 2], ['outer', 6, 5, 1], ['inner', 7, 2], ['outer', 8, 5, 3], ['inner', 9, 2],
      ['outer', 10, 9, 1], ['inner', 11, 2], ['outer', 13, 8, 5], ['inner', 15, 2], ['outer', 17, 11, 6],
    ],
    d: [0.88, 0.82, 0.9, 0.86, 0.9, 0.84, 0.92, 0.86, 0.9, 0.88],
    width: [1.8, 1.7, 1.9, 1.7, 1.8, 1.6, 1.9, 1.7, 1.8, 1.6],
    speed: 1.2,
  },
  snowflake: {
    label: '雪花花边',
    names: ['霜白雪花', '冰蓝雪花', '极光雪花', '雾凇雪花', '碎冰雪花', '冬夜雪花', '银辉雪花', '雪绒雪花', '冷杉雪花', '月光雪花'],
    colors: ['#93c5fd', '#67e8f9', '#a5f3fc', '#bfdbfe', '#7dd3fc', '#c7d2fe', '#e0f2fe', '#bae6fd', '#99f6e4', '#cffafe'],
    rows: [
      ['outer', 10, 7, 3], ['outer', 12, 7, 5], ['outer', 14, 9, 5], ['outer', 16, 11, 5], ['outer', 18, 11, 7],
      ['outer', 20, 13, 7], ['outer', 24, 17, 7], ['outer', 28, 19, 9], ['outer', 32, 21, 11], ['outer', 36, 23, 13],
    ],
    d: [0.58, 0.66, 0.6, 0.68, 0.62, 0.7, 0.64, 0.72, 0.66, 0.7],
    width: [1.4, 1.5, 1.4, 1.5, 1.3, 1.4, 1.3, 1.4, 1.2, 1.3],
    speed: 0.9,
  },
  geometry: {
    label: '几何对称',
    names: ['等辉几何', '同心几何', '对称几何', '秩序几何', '棱镜几何', '方格几何', '流线几何', '镜像几何', '圆融几何', '星阵几何'],
    colors: ['#34d399', '#2dd4bf', '#4ade80', '#86efac', '#a3e635', '#10b981', '#5eead4', '#6ee7b7', '#22c55e', '#84cc16'],
    rows: [
      ['inner', 3, 1], ['inner', 4, 1], ['inner', 8, 5], ['inner', 10, 3], ['inner', 12, 7],
      ['inner', 16, 3], ['inner', 20, 7], ['outer', 24, 19, 5], ['inner', 30, 11], ['outer', 40, 29, 11],
    ],
    d: [0.3, 0.35, 0.4, 0.33, 0.42, 0.38, 0.36, 0.4, 0.32, 0.37],
    width: [2.4, 2.6, 2.2, 2.5, 2.3, 2.4, 2.2, 2.3, 2.1, 2.2],
    speed: 0.8,
  },
  dense: {
    label: '繁密细线',
    names: ['密织繁丝', '幽紫繁丝', '银线繁丝', '夜阑繁丝', '经纬繁丝', '细雪繁丝', '千丝繁丝', '暗纹繁丝', '光栅繁丝', '雾隐繁丝'],
    colors: ['#a78bfa', '#c084fc', '#818cf8', '#8b5cf6', '#7c3aed', '#a5b4fc', '#d8b4fe', '#c4b5fd', '#9333ea', '#e9d5ff'],
    rows: [
      ['inner', 20, 11], ['inner', 24, 13], ['inner', 28, 15], ['inner', 30, 17], ['inner', 36, 19],
      ['inner', 40, 23], ['inner', 45, 22], ['inner', 50, 27], ['inner', 60, 29], ['inner', 72, 35],
    ],
    d: [0.68, 0.74, 0.7, 0.76, 0.72, 0.74, 0.7, 0.72, 0.74, 0.7],
    width: [1.1, 1, 1.1, 0.9, 1, 0.9, 1, 0.9, 0.8, 0.9],
    speed: 1.4,
  },
  minimal: {
    label: '简约大孔',
    names: ['疏影简约', '大孔简约', '留白简约', '圆舞简约', '极简弧线', '静水简约', '单线简约', '月弧简约', '轻描简约', '空谷简约'],
    colors: ['#e2e8f0', '#cbd5e1', '#f1f5f9', '#f8fafc', '#94a3b8', '#e5e7eb', '#d1d5db', '#f3f4f6', '#b6c2cf', '#fafafa'],
    rows: [
      ['outer', 3, 2, 1], ['outer', 4, 3, 1], ['inner', 5, 1], ['inner', 6, 1], ['inner', 7, 1],
      ['inner', 8, 1], ['inner', 10, 1], ['outer', 12, 11, 1], ['outer', 14, 13, 1], ['inner', 16, 1],
    ],
    d: [0.9, 0.88, 0.92, 0.9, 0.94, 0.9, 0.92, 0.86, 0.9, 0.88],
    width: [3.2, 3.4, 3, 3.2, 3.5, 3, 3.2, 3.4, 3, 3.2],
    speed: 0.9,
  },
}

const seenSignature = new Set()
const seenFile = new Set()
let total = 0

await rm(outDir, { recursive: true, force: true })
await mkdir(outDir, { recursive: true })

for (const [category, spec] of Object.entries(categories)) {
  if (spec.rows.length !== 10) throw new Error(`${category} 需要 10 条，实际 ${spec.rows.length}`)
  for (let i = 0; i < spec.rows.length; i++) {
    const row = spec.rows[i]
    const [mode, L, a, b] = row
    let ratio
    let ratioKey
    if (mode === 'inner') {
      ratio = innerRatio(L, a)
      ratioKey = `${mode}:${L}:${a}`
    } else {
      ratio = outerRatio(L, a, b)
      ratioKey = `${mode}:${a}:${b}`
    }
    const lobes = lobesOf(mode, ratio.R, ratio.r)
    if (lobes !== L) throw new Error(`${category}#${i + 1} 花瓣数不符：${lobes} != ${L}`)
    const g = gcd(ratio.R, ratio.r)
    const normalized = `${mode}:${ratio.R / g}:${ratio.r / g}`
    if (seenFile.has(normalized)) throw new Error(`齿比重复：${category}#${i + 1} ${normalized}`)
    seenFile.add(normalized)

    const d = spec.d[i]
    const holes = [d - 0.2, d - 0.04, d + 0.12, d + 0.26]
      .map((v) => Math.round(clamp(v, 0.12, 0.94) * 100) / 100)
      .filter((v, idx, arr) => arr.indexOf(v) === idx)
    const holeIndex = Math.min(2, holes.length - 1)
    const signature = `${mode}:${ratio.R / g}:${ratio.r / g}:${holes[holeIndex].toFixed(2)}`
    if (seenSignature.has(signature)) throw new Error(`签名重复：${category}#${i + 1} ${signature}`)
    seenSignature.add(signature)

    const name = spec.names[i]
    const teethGap = Math.abs(ratio.R - ratio.r)
    if (mode === 'inner' && teethGap / ratio.r > 30) throw new Error(`${name} 近圆退化`)
    if (ratio.R < 12 || ratio.R > 240 || ratio.r < 4 || ratio.r > 240) throw new Error(`${name} 齿数越界`)

    const percent = Math.round(holes[holeIndex] * 100)
    const config = {
      schemaVersion: 1,
      id: `builtin-${category}-${String(i + 1).padStart(2, '0')}`,
      name,
      mode,
      baseTeeth: ratio.R,
      rollingTeeth: ratio.r,
      penHoles: holes,
      defaults: {
        holeIndex,
        color: spec.colors[i],
        lineWidth: spec.width[i],
        speed: spec.speed,
      },
      meta: {
        description: `${mode === 'inner' ? '内切' : '外切'} ${ratio.R}:${ratio.r} · ${lobes} 瓣 · 笔孔 ${percent}%`,
        tags: [spec.label, mode === 'inner' ? '内切' : '外切', `${lobes}瓣`],
        category,
        source: 'builtin',
        createdAt: '2026-12-04T00:00:00Z',
      },
    }
    const file = path.join(outDir, `${category}-${String(i + 1).padStart(2, '0')}.json`)
    await writeFile(file, `${JSON.stringify(config, null, 2)}\n`, 'utf8')
    total++
  }
}

console.log(`generated ${total} presets in ${outDir}`)
