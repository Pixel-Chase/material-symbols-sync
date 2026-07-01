#!/usr/bin/env node

import { loadConfig } from './config.mjs'
import { collect as collectMiniprogramSrc } from './collectors/miniprogram-src.mjs'
import { collect as collectStitchHtml } from './collectors/stitch-html.mjs'
import { check, run } from './index.mjs'

const COLLECTORS = {
  'miniprogram-src': collectMiniprogramSrc,
  'stitch-html': collectStitchHtml,
}

function parseArgs(argv) {
  const options = { configPath: '', collectOnly: false, check: false }

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]

    if (arg === '--config') {
      options.configPath = argv[index + 1] ?? ''
      index += 1
    } else if (arg.startsWith('--config=')) {
      options.configPath = arg.slice('--config='.length)
    } else if (arg === '--collect-only') {
      options.collectOnly = true
    } else if (arg === '--check') {
      options.check = true
    } else if (arg === '--help' || arg === '-h') {
      options.help = true
    }
  }

  return options
}

function printHelp() {
  console.log(`msym-sync — 从项目源(小程序 src + Stitch HTML)抽取 Material Symbols 子集字体

用法:
  msym-sync                 读取配置，下载子集字体并写入产物
  msym-sync --check         CI 模式：产物有差异/缺失则非零退出，不写盘
  msym-sync --collect-only  仅扫描并打印图标并集(不联网，用于快速校验)
  msym-sync --config <path> 指定配置文件
  msym-sync --help

配置: 项目根目录的 material-symbols.config.mjs`)
}

function formatList(icons) {
  return icons.length > 0 ? icons.join(', ') : '-'
}

async function collectOnly(options) {
  const config = await loadConfig({ configPath: options.configPath })
  const merged = new Set()

  console.log(`config: ${config.configPath}`)

  for (const collector of config.collectors) {
    const icons = await COLLECTORS[collector.type](collector, config)

    for (const icon of icons) {
      merged.add(icon)
    }

    console.log(`- ${collector.type} (${collector.root}): ${icons.size} icons`)
  }

  console.log(`= union: ${merged.size} icons`)
}

async function main() {
  const options = parseArgs(process.argv.slice(2))

  if (options.help) {
    printHelp()
    return
  }

  if (options.collectOnly) {
    await collectOnly(options)
    return
  }

  if (options.check) {
    const { icons, stale } = await check({ configPath: options.configPath })

    if (stale.length === 0) {
      console.log(`产物已是最新 (${icons.length} icons)`)
      return
    }

    console.error(`产物需重新生成 (${icons.length} icons)，请运行 msym-sync：`)
    for (const item of stale) {
      console.error(`- ${item.relPath} (${item.reason})`)
    }
    process.exitCode = 1
    return
  }

  const { icons, perSource, subsets, written, diff } = await run({
    configPath: options.configPath,
  })

  console.log('Material Symbols 子集字体已同步')
  console.log(`- icons: ${icons.length}`)

  for (const source of perSource) {
    console.log(`  · ${source.type} (${source.root}): ${source.count}`)
  }

  for (const [format, subset] of subsets) {
    console.log(`- ${format}: ${subset.buffer.length} bytes`)
  }

  console.log(`- files: ${written.join(', ')}`)
  console.log(`- added: ${formatList(diff.added)}`)
  console.log(`- removed: ${formatList(diff.removed)}`)
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
