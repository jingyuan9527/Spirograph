export function newId(prefix = 'gear'): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return `${prefix}-${crypto.randomUUID()}`
  }
  return `${prefix}-${Math.random().toString(16).slice(2)}${Date.now().toString(16)}`
}
