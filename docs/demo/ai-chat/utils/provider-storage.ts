import { PROVIDER_STORAGE_KEY } from "../constants/chat"

/** VitePress 构建期会做 SSR，服务端没有 localStorage。 */
export function readStoredProviderId(): string {
  if (typeof localStorage === "undefined") return ""
  try {
    return localStorage.getItem(PROVIDER_STORAGE_KEY) || ""
  } catch {
    return ""
  }
}

export function storeProviderId(id: string): void {
  if (typeof localStorage === "undefined") return
  try {
    localStorage.setItem(PROVIDER_STORAGE_KEY, id)
  } catch {
    // 存储不可用时仅失去「记住上次选择」，不影响当前会话
  }
}

export function clearStoredProviderId(): void {
  if (typeof localStorage === "undefined") return
  try {
    localStorage.removeItem(PROVIDER_STORAGE_KEY)
  } catch {
    // 存储不可用时无需额外处理
  }
}
