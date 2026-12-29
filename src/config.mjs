import { access } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const CONFIG_BASENAMES = [
  'material-symbols.config.mjs',
  'material-symbols.config.js',
]

const DEFAULT_AXIS = 'opsz,wght,FILL,GRAD@24,100..700,0..1,0'
const DEFAULT_BUDGET_BYTES = 50 * 1024

async function fileExists(filePath) {
  try {
    await access(filePath)
    return true
  } catch {
    return false
  }
}

// 从 startDir 逐级向上查找配置文件。配置所在目录即"项目根"，
// 之后所有 collector / emit 路径都相对它解析，与 monorepo / 单包结构无关。
async function discoverConfigPath(startDir) {
  let current = path.resolve(startDir)

  while (true) {
    for (const basename of CONFIG_BASENAMES) {
      const candidate = path.join(current, basename)

      if (await fileExists(candidate)) {
        return candidate
      }
    }

    const parent = path.dirname(current)

    if (parent === current) {
      return ''
    }

    current = parent
  }
}

function normalizeCollector(collector, index) {
  if (!collector || typeof collector.type !== 'string') {
    throw new Error(`collectors[${index}] 缺少 type`)
  }

  if (collector.type === 'miniprogram-src') {
    return {
      type: 'miniprogram-src',
      root: collector.root ?? 'src',
      iconPropertyNames: collector.iconPropertyNames ?? [
        'actionIcon',
        'icon',
        'iconName',
        'leftIcon',
        'rightIcon',
        'statusIcon',
      ],
      jsxIconTag: collector.jsxIconTag ?? 'MaterialIcon',
    }
  }

  if (collector.type === 'stitch-html') {
    return {
      type: 'stitch-html',
      root: collector.root ?? 'stitch/app/html',
      optional: collector.optional ?? true,
    }
  }

  throw new Error(`collectors[${index}] 未知 type：${collector.type}`)
}

function normalizeEmit(emit, index) {
  if (!emit || typeof emit.file !== 'string') {
    throw new Error(`emit[${index}] 缺少 file`)
  }

  const format = emit.format ?? 'woff'

  if (format !== 'woff' && format !== 'woff2') {
    throw new Error(`emit[${index}] format 只支持 woff / woff2`)
  }

  const inline = emit.inline ?? true

  if (!inline && typeof emit.fontFile !== 'string') {
    throw new Error(`emit[${index}] inline=false 时必须提供 fontFile（字体落盘路径）`)
  }

  return { file: emit.file, format, inline, fontFile: emit.fontFile ?? '' }
}

export async function loadConfig({ cwd = process.cwd(), configPath = '' } = {}) {
  const resolvedConfigPath = configPath
    ? path.resolve(cwd, configPath)
    : await discoverConfigPath(cwd)

  if (!resolvedConfigPath) {
    throw new Error('未找到 material-symbols.config.mjs（从 cwd 向上查找）')
  }

  const module = await import(pathToFileURL(resolvedConfigPath).href)
  const raw = module.default ?? module.config

  if (!raw || typeof raw !== 'object') {
    throw new Error(`配置文件未默认导出对象：${resolvedConfigPath}`)
  }

  const configDir = path.dirname(resolvedConfigPath)
  const collectors = (raw.collectors ?? []).map(normalizeCollector)
  const emit = (raw.emit ?? []).map(normalizeEmit)

  if (collectors.length === 0) {
    throw new Error('配置 collectors 为空，无图标来源')
  }

  if (emit.length === 0) {
    throw new Error('配置 emit 为空，无产物输出')
  }

  const fontFamily = raw.fontFamily ?? 'Material Symbols Outlined'

  return {
    configPath: resolvedConfigPath,
    configDir,
    fontFamily,
    // 产物 @font-face 的字体名。同一页面内多份子集字体同名会互相覆盖，需各自命名。
    outputFamily: raw.outputFamily ?? fontFamily,
    axis: raw.axis ?? DEFAULT_AXIS,
    budgetBytes: raw.budgetBytes ?? DEFAULT_BUDGET_BYTES,
    manifest: raw.manifest ?? '',
    collectors,
    emit,
    resolve(target) {
      return path.resolve(configDir, target)
    },
  }
}
