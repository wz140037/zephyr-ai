// 对话接口地址：统一走同源 /api/chat
//   dev  → VitePress 的 vite 代理转发到 127.0.0.1:8090（见 .vitepress/config.mts）
//   线上 → 本机 Node 静态服务把 /api/chat 反代到 zephyr-ai-service(:8090)
// 前端不再持有 API key，也不再直连第三方模型服务。
const env = (import.meta as any).env

export const chatEndpoint = '/api/chat'

// 展示用模型名。服务端有自己的默认值，这里只给 UI 显示
export const modelLabel = env.VITE_MODEL_LABEL ?? 'Qwen3-4B'
export const model = 'qwen3-4b'

// 系统提示词：决定回答风格和边界。可用 VITE_SYSTEM_PROMPT 覆盖
export const systemPrompt =
  env.VITE_SYSTEM_PROMPT ??
  '你是 Zephyr AI 助手。回答简洁、准确、有条理；讲步骤或做对比时用 Markdown 列表或表格。' +
  '不确定的内容要明确说明不确定，不要编造。'
