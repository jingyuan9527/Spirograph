import { normalizeGear } from '@/lib/validate'
import type { GearConfig } from '@/types'

/** base64url（无填充）与 Go internal/share 保持一致。 */
function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  const b64 = btoa(binary)
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function base64UrlToBytes(value: string): Uint8Array {
  const b64 = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4)
  const binary = atob(b64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

export function encodeGear(config: GearConfig): string {
  const bytes = new TextEncoder().encode(JSON.stringify(config))
  return bytesToBase64Url(bytes)
}

export function decodeGear(encoded: string): GearConfig {
  const text = new TextDecoder().decode(base64UrlToBytes(encoded.trim()))
  const parsed = JSON.parse(text) as GearConfig
  return normalizeGear(parsed)
}

export function parseShareHash(hash = window.location.hash): GearConfig | null {
  const raw = hash.replace(/^#/, '')
  if (!raw.startsWith('g=')) return null
  try {
    return decodeGear(raw.slice(2))
  } catch (error) {
    console.warn('[share] 无法解析分享链接', error)
    return null
  }
}

export function buildShareLink(config: GearConfig, base = `${window.location.origin}${window.location.pathname}`): string {
  return `${base.replace(/\/$/, '')}/#g=${encodeGear(config)}`
}
