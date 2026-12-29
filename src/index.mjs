import crypto from 'node:crypto'
import { readFile } from 'node:fs/promises'

import { loadConfig } from './config.mjs'
import { collect as collectMiniprogramSrc } from './collectors/miniprogram-src.mjs'
import { collect as collectStitchHtml } from './collectors/stitch-html.mjs'
import { buildOutputs, checkOutputs, writeOutputs } from './emit.mjs'
import { fetchSubsets } from './subset.mjs'

const COLLECTORS = {
  'miniprogram-src': collectMiniprogramSrc,
  'stitch-html': collectStitchHtml,
}

// 多来源求并集：每个 collector 各自产出图标集，合并去重后排序。
async function collectIcons(config) {
  const perSource = []

  for (const collector of config.collectors) {
    const run = COLLECTORS[collector.type]
    const icons = await run(collector, config)
    perSource.push({ type: collector.type, root: collector.root, count: icons.size, icons })
  }

  const merged = new Set()

  for (const source of perSource) {
    for (const icon of source.icons) {
      merged.add(icon)
    }
  }

  return {
    icons: [...merged].sort((first, second) => first.localeCompare(second)),
    perSource,
  }
}

async function readPreviousIcons(manifestPath) {
  try {
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))

    return Array.isArray(manifest.icons)
      ? manifest.icons.filter((icon) => typeof icon === 'string')
      : []
  } catch {
    return []
  }
}

function diffIcons(previousIcons, nextIcons) {
  const previousSet = new Set(previousIcons)
  const nextSet = new Set(nextIcons)

  return {
    added: nextIcons.filter((icon) => !previousSet.has(icon)),
    removed: previousIcons.filter((icon) => !nextSet.has(icon)),
  }
}

function buildManifestContent({ config, icons, perSource, subsets, written }) {
  const manifest = {
    fontFamily: config.fontFamily,
    axis: config.axis,
    icons,
    iconSources: perSource.map((source) => ({
      type: source.type,
      root: source.root,
      count: source.count,
    })),
    subsets: [...subsets].map(([format, subset]) => ({
      format,
      sizeBytes: subset.buffer.length,
      sha256: crypto.createHash('sha256').update(subset.buffer).digest('hex'),
      googleFontsVersion: subset.version,
    })),
    generatedFiles: written,
  }

  return Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
}

// 计算所有待写出产物(字体/CSS + manifest)，不触盘。
// check 与正式写盘共用此函数，保证比对口径一致。
async function planOutputs({ check = false, cwd, configPath } = {}) {
  const config = await loadConfig({ cwd, configPath })
  const { icons, perSource } = await collectIcons(config)

  if (icons.length === 0) {
    throw new Error('未扫描到任何 Material Symbols 图标名')
  }

  const formats = [...new Set(config.emit.map((target) => target.format))]
  const subsets = await fetchSubsets({ family: config.fontFamily, axis: config.axis, icons, formats })

  for (const [format, subset] of subsets) {
    if (subset.buffer.length > config.budgetBytes) {
      throw new Error(
        `${format} 子集字体过大：${subset.buffer.length} bytes，超过预算 ${config.budgetBytes} bytes。请检查图标清单是否误扫。`,
      )
    }
  }

  const fontOutputs = buildOutputs({ config, subsets, fontFamily: config.outputFamily })
  const written = fontOutputs.map((output) => output.relPath)
  const outputs = [...fontOutputs]
  let diff = { added: [], removed: [] }

  if (config.manifest) {
    const manifestPath = config.resolve(config.manifest)

    if (!check) {
      diff = diffIcons(await readPreviousIcons(manifestPath), icons)
    }

    outputs.push({
      relPath: config.manifest,
      absPath: manifestPath,
      content: buildManifestContent({ config, icons, perSource, subsets, written }),
    })
  }

  return { config, icons, perSource, subsets, outputs, diff }
}

export async function run({ cwd, configPath } = {}) {
  const plan = await planOutputs({ check: false, cwd, configPath })
  const written = await writeOutputs(plan.outputs)

  return { ...plan, written }
}

export async function check({ cwd, configPath } = {}) {
  const plan = await planOutputs({ check: true, cwd, configPath })
  const stale = await checkOutputs(plan.outputs)

  return { ...plan, stale }
}
