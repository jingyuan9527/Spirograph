/**
 * 齿轮配置是纯 JSON 数据。Vue/Pinia 会把对象包成响应式 Proxy，
 * structuredClone 无法克隆 Proxy，因此统一走 JSON 深拷贝。
 */
export function cloneGear<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}
