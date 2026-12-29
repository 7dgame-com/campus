import { isParentMessage, parentTarget } from './hostOrigin'

const TOKEN_KEY = 'campus-plugin-token'
const REFRESH_TOKEN_KEY = 'campus-plugin-refresh-token'

/** 是否在 iframe 中运行 */
export function isInIframe(): boolean {
  try {
    return window.self !== window.top
  } catch {
    return true
  }
}

// Embedded sessions belong to a single iframe. Only standalone mode uses
// its own persisted login, which must not be read or overwritten by the host.
const embedded = isInIframe()
let sessionRevision = 0
export function getSessionRevision() {
  return sessionRevision
}
let access: string | null = null
let refresh: string | null = null

export function getToken(): string | null {
  return embedded ? access : localStorage.getItem(TOKEN_KEY)
}

export function setToken(token: string) {
  if (embedded) access = token
  else localStorage.setItem(TOKEN_KEY, token)
}

export function removeToken() {
  sessionRevision++
  if (embedded) access = null
  else localStorage.removeItem(TOKEN_KEY)
}

export function getRefreshToken(): string | null {
  return embedded ? refresh : localStorage.getItem(REFRESH_TOKEN_KEY)
}

export function setRefreshToken(token: string) {
  if (embedded) refresh = token
  else localStorage.setItem(REFRESH_TOKEN_KEY, token)
}

export function removeRefreshToken() {
  if (embedded) refresh = null
  else localStorage.removeItem(REFRESH_TOKEN_KEY)
}

export function removeAllTokens() {
  removeToken()
  removeRefreshToken()
}

/**
 * 监听主框架的 postMessage，接收 INIT / TOKEN_UPDATE / DESTROY 消息
 *
 * 返回 cleanup 函数，调用方应在组件卸载时（onBeforeUnmount）执行以移除监听器。
 * 注意：PLUGIN_READY 握手由 usePluginMessageBridge 统一负责，此函数不再发送。
 */
export function listenForParentToken(callback: (token: string) => void): () => void {
  function handleMessage(event: MessageEvent) {
    if (!isParentMessage(event)) return

    const { type, payload } = event.data || {}

    if (type === 'INIT' && typeof payload?.token === 'string' && payload.token.trim()) {
      setToken(payload.token)
      callback(payload.token)
    }

    if (type === 'TOKEN_UPDATE' && typeof payload?.token === 'string' && payload.token.trim()) {
      setToken(payload.token)
      callback(payload.token)
    }

    if (type === 'DESTROY') {
      removeAllTokens()
    }
  }

  window.addEventListener('message', handleMessage)
  return () => window.removeEventListener('message', handleMessage)
}

/**
 * 通过 postMessage 请求主框架刷新 token
 */
export function requestParentTokenRefresh(): Promise<{
  accessToken: string
} | null> {
  const timeout = Number(import.meta.env.VITE_IFRAME_REFRESH_TIMEOUT) || 3000

  return new Promise((resolve) => {
    let settled = false

    const onMessage = (event: MessageEvent) => {
      if (!isParentMessage(event)) return

      const { type, payload } = event.data || {}
      if (type === 'DESTROY') finish(null)
      if (type === 'TOKEN_UPDATE' && typeof payload?.token === 'string' && payload.token.trim()) {
        finish({ accessToken: payload.token.trim() })
      }
    }

    function finish(result: { accessToken: string } | null) {
      if (settled) return
      settled = true
      clearTimeout(timer)
      window.removeEventListener('message', onMessage)
      resolve(result)
    }

    const timer = setTimeout(() => finish(null), timeout)
    window.addEventListener('message', onMessage)
    window.parent.postMessage(
      { type: 'TOKEN_REFRESH_REQUEST', id: `token-refresh-request-${Date.now()}` },
      parentTarget(),
    )
  })
}
