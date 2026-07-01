const GOOGLE_FONTS_CSS_URL = 'https://fonts.googleapis.com/css2'

// 小程序底层只识别 WOFF：用老 IE UA 才能让 Google 返回 WOFF；
// 现代 UA 则返回 WOFF2，供普通 Web 项目使用。
const USER_AGENT_BY_FORMAT = {
  woff: 'Mozilla/5.0 (compatible; MSIE 9.0; Windows NT 6.1; Trident/5.0)',
  woff2:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
}

const MAGIC_BY_FORMAT = {
  woff: 'wOFF',
  woff2: 'wOF2',
}

function buildCssUrl({ family, axis, icons }) {
  const familySelector = `${family.replace(/ /g, '+')}:${axis}`

  return `${GOOGLE_FONTS_CSS_URL}?family=${familySelector}&icon_names=${icons.join(',')}&display=block`
}

async function fetchText(url, format) {
  const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT_BY_FORMAT[format] } })
  const text = await response.text()

  if (!response.ok) {
    throw new Error(`Google Fonts CSS 请求失败：${response.status}\n${text.slice(0, 800)}`)
  }

  return text
}

function extractFontUrl(cssText, format) {
  const pattern = new RegExp(`src:\\s*url\\(([^)]+)\\)\\s*format\\(['"]${format}['"]\\)`)
  const match = cssText.match(pattern)

  if (!match?.[1]) {
    throw new Error(`Google Fonts 未返回 ${format} 字体地址：\n${cssText}`)
  }

  return match[1]
}

function extractGoogleFontsVersion(fontUrl) {
  try {
    return new URL(fontUrl).searchParams.get('v') ?? ''
  } catch {
    return ''
  }
}

async function fetchFontBuffer(fontUrl, format) {
  const response = await fetch(fontUrl, { headers: { 'User-Agent': USER_AGENT_BY_FORMAT[format] } })
  const buffer = Buffer.from(await response.arrayBuffer())

  if (!response.ok) {
    throw new Error(`Google Fonts 字体下载失败：${response.status}`)
  }

  if (buffer.subarray(0, 4).toString('ascii') !== MAGIC_BY_FORMAT[format]) {
    throw new Error(`下载的字体不是 ${format} 格式：${fontUrl}`)
  }

  return buffer
}

// 每种 format 各下载一次子集字体，返回 { format -> { buffer, fontUrl, version } }。
export async function fetchSubsets({ family, axis, icons, formats }) {
  const result = new Map()

  for (const format of formats) {
    const cssUrl = buildCssUrl({ family, axis, icons })
    const cssText = await fetchText(cssUrl, format)
    const fontUrl = extractFontUrl(cssText, format)
    const buffer = await fetchFontBuffer(fontUrl, format)

    result.set(format, { buffer, fontUrl, version: extractGoogleFontsVersion(fontUrl) })
  }

  return result
}
