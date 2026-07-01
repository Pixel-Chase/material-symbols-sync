import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'

import { isIconName } from '../icon-name.mjs'

// typescript 仅本 collector 需要，惰性加载：纯 stitch-html 用法与 --help/--collect-only
// 不会因为缺少 typescript 而失败。
let ts

async function loadTypescript() {
  if (!ts) {
    ts = (await import('typescript')).default
  }

  return ts
}

function isSourceFile(filePath) {
  return (
    (filePath.endsWith('.ts') || filePath.endsWith('.tsx')) &&
    !filePath.endsWith('.d.ts') &&
    !filePath.endsWith('.test.ts') &&
    !filePath.endsWith('.test.tsx')
  )
}

async function listSourceFiles(directory) {
  let entries

  try {
    entries = await readdir(directory, { withFileTypes: true })
  } catch {
    return []
  }

  const files = []

  for (const entry of entries) {
    const entryPath = path.join(directory, entry.name)

    if (entry.isDirectory()) {
      files.push(...(await listSourceFiles(entryPath)))
      continue
    }

    if (entry.isFile() && isSourceFile(entryPath)) {
      files.push(entryPath)
    }
  }

  return files
}

function getPropertyNameText(name) {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) {
    return name.text
  }

  return ''
}

function getBindingNameText(name) {
  return ts.isIdentifier(name) ? name.text : ''
}

function collectStringIcons(node, icons) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    if (isIconName(node.text)) {
      icons.add(node.text)
    }
    return
  }

  if (ts.isConditionalExpression(node)) {
    collectStringIcons(node.whenTrue, icons)
    collectStringIcons(node.whenFalse, icons)
    return
  }

  if (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isTypeAssertionExpression(node) ||
    ts.isSatisfiesExpression(node)
  ) {
    collectStringIcons(node.expression, icons)
    return
  }

  if (ts.isArrayLiteralExpression(node)) {
    for (const element of node.elements) {
      collectStringIcons(element, icons)
    }
  }
}

function collectJsxInitializerIcons(initializer, icons) {
  if (!initializer) {
    return
  }

  if (ts.isStringLiteral(initializer)) {
    if (isIconName(initializer.text)) {
      icons.add(initializer.text)
    }
    return
  }

  if (ts.isJsxExpression(initializer) && initializer.expression) {
    collectStringIcons(initializer.expression, icons)
  }
}

function collectIconsFromSource(filePath, sourceText, options) {
  const { iconPropertyNames, jsxIconTag } = options
  const icons = new Set()
  const sourceFile = ts.createSourceFile(
    filePath,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  )

  function visit(node) {
    if (ts.isPropertyAssignment(node)) {
      const propertyName = getPropertyNameText(node.name)

      if (iconPropertyNames.has(propertyName)) {
        collectStringIcons(node.initializer, icons)
      }
    }

    if (ts.isBindingElement(node)) {
      const bindingName = getBindingNameText(node.name)

      if (iconPropertyNames.has(bindingName) && node.initializer) {
        collectStringIcons(node.initializer, icons)
      }
    }

    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tagName = node.tagName.getText(sourceFile)

      for (const property of node.attributes.properties) {
        if (!ts.isJsxAttribute(property)) {
          continue
        }

        const attributeName = property.name.text
        const shouldCollect =
          (attributeName === 'name' && tagName === jsxIconTag) ||
          iconPropertyNames.has(attributeName)

        if (shouldCollect) {
          collectJsxInitializerIcons(property.initializer, icons)
        }
      }
    }

    ts.forEachChild(node, visit)
  }

  visit(sourceFile)

  return icons
}

export async function collect(collector, config) {
  await loadTypescript()
  const root = config.resolve(collector.root)
  const iconPropertyNames = new Set(collector.iconPropertyNames)
  const options = { iconPropertyNames, jsxIconTag: collector.jsxIconTag }
  const sourceFiles = await listSourceFiles(root)
  const icons = new Set()

  for (const filePath of sourceFiles) {
    const sourceText = await readFile(filePath, 'utf8')

    for (const icon of collectIconsFromSource(filePath, sourceText, options)) {
      icons.add(icon)
    }
  }

  return icons
}
