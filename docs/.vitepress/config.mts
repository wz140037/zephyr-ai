import { defineConfig } from 'vitepress'

// 本机 AI 服务（zephyr-ai-service），dev 时由 vite 代理转发
const AI_UPSTREAM = process.env.ZEPHYR_AI_UPSTREAM || 'http://127.0.0.1:8090'

interface ProxyTarget {
  on(event: string, listener: (...args: any[]) => void): void
}

interface ProxyResponse {
  complete?: boolean
  destroyed?: boolean
  destroy: () => void
  on: (event: string, listener: (...args: any[]) => void) => void
}

interface ProxyRequest {
  destroyed?: boolean
  destroy: () => void
}

interface ClientResponse {
  headersSent: boolean
  writableEnded: boolean
  destroy: () => void
  writeHead: (status: number, headers: Record<string, string>) => void
  end: (body?: string) => void
  on: (event: string, listener: (...args: any[]) => void) => void
}

/**
 * http-proxy 的默认 pipe 在上游流中途断开时不会主动销毁浏览器响应，页面会一直停在
 * “思考中”。这里显式监听上游 aborted/error/非正常 close，并同步取消反向连接。
 */
function configureAbortSafeProxy(proxy: ProxyTarget): void {
  proxy.on('proxyRes', (proxyRes: ProxyResponse, _req: unknown, res: ClientResponse) => {
    let settled = false
    const abortClient = () => {
      if (settled) return
      settled = true
      if (!proxyRes.destroyed) proxyRes.destroy()
      if (!res.writableEnded) res.destroy()
    }

    proxyRes.on('aborted', abortClient)
    proxyRes.on('error', abortClient)
    proxyRes.on('close', () => {
      if (!proxyRes.complete) abortClient()
    })
    proxyRes.on('end', () => {
      if (proxyRes.complete) settled = true
    })
  })

  proxy.on('proxyReq', (proxyReq: ProxyRequest, _req: unknown, res: ClientResponse) => {
    res.on('close', () => {
      if (!res.writableEnded && !proxyReq.destroyed) proxyReq.destroy()
    })
  })

  proxy.on('error', (_err: unknown, _req: unknown, res?: ClientResponse) => {
    if (!res) return
    if (!res.headersSent) {
      res.writeHead(502, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store'
      })
      res.end(JSON.stringify({ error: 'upstream_unavailable' }))
    } else if (!res.writableEnded) {
      res.destroy()
    }
  })
}

function createApiProxy() {
  return {
    target: AI_UPSTREAM,
    changeOrigin: true,
    configure: configureAbortSafeProxy
  }
}

export default defineConfig({
  base: '/',
  // 站内链接不带 .html（GitHub Pages 对 /ai-chat 会自动补 .html 返回，地址栏保持 /ai-chat）
  cleanUrls: true,
  // 文件保持 docs/demo/ai-chat/，但输出到根路径 /ai-chat（无尾斜杠）
  rewrites: {
    'demo/ai-chat/index.md': 'ai-chat.md'
  },
  // 验收报告由外部代理维护，不参与文档站点构建
  srcExclude: ['reports/**'],
  title: 'Zephyr AI',
  description: '轻量、实用的 AI 应用示例平台',
  lang: 'zh-CN',
  head: [
    ['link', { rel: 'icon', type: 'image/svg+xml', href: '/image/logo.svg' }],
    // 兜底：http 打开自己的域名时强制跳 https，保证同源 API 与 Origin 校验一致
    ['script', {}, "if(location.protocol==='http:'&&/(^|\\.)songnomii\\.top$/.test(location.hostname)){location.replace('https://'+location.host+location.pathname+location.search)}"],
  ],
  themeConfig: {
    logo: '/image/logo.svg',
    socialLinks: [
      { icon: 'github', link: 'https://github.com/vuejs/vitepress' }
    ]
  },
  vite: {
    server: {
      host: true,
      // dev 代理：前端只请求同源接口，密钥全部由 zephyr-ai-service 在服务端注入
      proxy: {
        '/api/chat': createApiProxy(),
        '/api/providers': createApiProxy(),
        '/api/rerank': createApiProxy()
      }
    }
  }
})
