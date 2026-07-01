import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'

import { isIconName } from '../icon-name.mjs'

// 仅命中 class 含 material-symbols-outlined 的元素，并取紧随其后的图标名文本，
// 避免把设计稿里的普通文案误判为图标。
const STITCH_ICON_PATTERN = /class=["'][^"']*material-symbols-outlined[^"']*["'][^>]*>\s*([a-z][a-z0-9_]*)\s*</g

async function listHtmlFiles(directory) {
  try {
    const entries = await readdir(directory, { withFileTypes: true })

    return entries
      .filter((entry) => entry.isFile() && entry.name.endsWith('.html'))
      .map((entry) => path.join(directory, entry.name))
  } catch {
    return []
  }
}

export async function collect(collector, config) {
  const root = config.resolve(collector.root)
  const htmlFiles = await listHtmlFiles(root)

  if (htmlFiles.length === 0 && !collector.optional) {
    throw new Error(`stitch-html 来源无 HTML 文件：${root}`)
  }

  const icons = new Set()

  for (const filePath of htmlFiles) {
    const htmlText = await readFile(filePath, 'utf8')

    for (const match of htmlText.matchAll(STITCH_ICON_PATTERN)) {
      const value = match[1]

      if (isIconName(value)) {
        icons.add(value)
      }
    }
  }

  return icons
}
