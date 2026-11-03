import { defineConfig } from 'vitepress'

// 本机 AI 服务（zephyr-ai-service），dev 时由 vite 代理转发
const AI_UPSTREAM = process.env.ZEPHYR_AI_UPSTREAM || 'http://127.0.0.1:8090'

export default defineConfig({
  base: '/',
  // 站内链接不带 .html（GitHub Pages 对 /ai-chat 会自动补 .html 返回，地址栏保持 /ai-chat）
  cleanUrls: true,
  // 文件保持 docs/demo/ai-chat/，但输出到根路径 /ai-chat（无尾斜杠）
  rewrites: {
    'demo/ai-chat/index.md': 'ai-chat.md'
  },
  title: 'Zephyr AI',
  description: '轻量、实用的 AI 应用示例平台',
  lang: 'zh-CN',
  head: [
    ['link', { rel: 'icon', type: 'image/svg+xml', href: '/image/logo.svg' }],
    // 兜底：http 打开自己的域名时强制跳 https（否则 Origin 是 http://，Worker 白名单只放行 https，对话会 403）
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
      // dev 代理：前端只请求同源接口，密钥都留在 Node 侧
      proxy: {
        '/api/chat': {
          target: AI_UPSTREAM,
          changeOrigin: true
        },
        // DeepSeek 官方：线上由 fileserver 补 key，dev 下从环境变量读
        '/api/deepseek': {
          target: 'https://api.deepseek.com',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api\/deepseek/, ''),
          configure: (proxy) => {
            proxy.on('proxyReq', (proxyReq) => {
              const key = process.env.DEEPSEEK_API_KEY
              if (key) proxyReq.setHeader('Authorization', `Bearer ${key}`)
            })
          }
        }
      }
    }
  }
})
