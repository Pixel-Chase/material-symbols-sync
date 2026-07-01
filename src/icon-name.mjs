// Material Symbols 图标名约定：小写字母/数字/下划线，且不以下划线开头。
export function isIconName(value) {
  return /^[a-z0-9][a-z0-9_]*$/.test(value)
}
