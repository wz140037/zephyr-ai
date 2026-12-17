# zephyr-ai

AI 智能体代码示例库，基于 VitePress 展示可运行的 AI 应用演示。

## 路由与接口

| 路径 | 来源 | 说明 |
| --- | --- | --- |
| `/` | `docs/index.md` | 演示平台首页 |
| `/ai-chat` | `docs/demo/ai-chat/index.md` → `chat.vue` | AI 智能问答页 |

- VitePress 保持 `base: '/'`、`cleanUrls: true` 与 `rewrites['demo/ai-chat/index.md'] = 'ai-chat.md'`，页面源码在 `docs/demo/ai-chat/`，输出路径保持 `/ai-chat`。
- `docs/public/demo/ai-chat/index.html` 是旧链接的静态跳转页，指向 `/ai-chat`；图标与图片继续留在 `docs/public`，保持固定 URL。
- 前端只请求同源接口 `/api/chat`、`/api/providers`、`/api/rerank`。开发环境由 `docs/.vitepress/config.mts` 代理到 `ZEPHYR_AI_UPSTREAM`（默认 `http://127.0.0.1:8090`），并显式传播上游中断与客户端取消。
- 模型密钥只保存在 `zephyr-ai-service/config/local.yaml`，浏览器产物、localStorage 与网关配置均不保存密钥。

## 生产同源网关

仓库交付零依赖 Node.js 20+ 网关 `deploy/gateway.mjs`，负责托管 `docs/.vitepress/dist` 并将三个 `/api/*` 接口同源转发到 `zephyr-ai-service`。网关默认监听 `127.0.0.1:8080`，由外层 HTTPS 反向代理接入，不直接暴露公网端口。静态入口不受外部 Referer 影响，Origin/Sec-Fetch-Site 校验仅作用于 `/api/*`。它支持 SSE 无缓冲逐块输出、上游中断传播与客户端取消传播；外层代理必须覆盖 `X-Forwarded-Host` 与 `X-Forwarded-Proto`。配置说明和部署步骤见 `deploy/README.md` 与 `deploy/gateway.env.example`。

- `pnpm docs:publish` 只把静态产物发布到 GitHub Pages，不包含 API 网关。仅做静态发布时，`/api/providers` 与 `/api/chat` 不会可用。
- 生产上线必须在目标环境实际启动同源网关并由外层 HTTPS 反向代理接入，或将等价的无缓冲反向代理配置纳入部署。当前仓库不包含生产部署凭据，构建通过不代表已上线。
- `pnpm gateway:verify` 使用临时 mock 上游与临时网关自动验证三个接口、SSE 非缓冲、上游中断、客户端取消、Origin/OPTIONS、外部 Referer 静态导航、跨站 API 403 和静态 clean URL。

## 前端模块边界

```text
docs/
├─ .vitepress/
│  ├─ config.mts                 # 路由、rewrites、开发同源代理与中断传播
│  └─ theme/
│     ├─ tokens.css              # 集中设计变量（颜色、间距、圆角、阴影、动效）
│     ├─ style.css               # VitePress 站点级样式
│     └─ index.ts
├─ demo/
│  ├─ api/
│  │  ├─ transport.ts            # fetch、HTTP 错误、SSE 解析、取消与空闲超时
│  │  ├─ chat.ts                 # /api/chat 请求/响应 DTO 与流式接口
│  │  └─ provider.ts             # /api/providers DTO、逐项运行时校验与查询接口
│  └─ ai-chat/
│     ├─ index.md                # VitePress 页面入口
│     ├─ chat.vue                # 页面编排与布局
│     ├─ components/             # 页面私有展示组件与流式 Markdown 缓存
│     ├─ composables/            # 对话会话、provider 目录、横竖屏测高、自动滚动
│     ├─ config/                 # 环境提示词与 provider 兜底配置
│     ├─ constants/              # 固定业务常量、状态提示文案
│     ├─ types/                  # 页面视图模型
│     └─ utils/                  # Markdown 安全渲染、历史规范化、偏好存储
└─ public/                       # 固定 URL 的图标、图片与旧路由跳转页
deploy/
├─ gateway.mjs                   # 生产同源静态托管与 /api/* 反向代理网关
├─ verify-gateway.mjs            # 网关自动验证脚本
├─ gateway.env.example           # 网关环境变量示例
└─ README.md                     # 部署、反向代理与上线验收步骤
```

- 页面入口 `chat.vue` 只负责组装组件与连接 composable，不直接发起请求或处理 SSE。
- API 按资源实体组织为 `chat`、`provider` 与低层 `transport`，请求/响应 DTO 留在各自 API 模块。
- `constants/` 只放固定常量与文案；`config/` 放可由环境覆盖的提示词和兜底 provider 配置；运行时消息、历史、选中 provider 等可变状态留在 composable 与存储工具中。
- 展示组件只接收类型化输入并发出意图事件；页面私有组件保留在 `docs/demo/ai-chat/components/`。
- 模板不写静态 `style`，仅视口高度使用运行时 `:style` 绑定；颜色等视觉值统一来自 `tokens.css` 变量。
- 对话请求与 provider 请求均通过 `AbortController` 在卸载、替换或失败时取消；SSE 读取支持 LF、CRLF、纯 CR、多行 data、跨 chunk UTF-8 与 60 秒流空闲超时。
- 空回答、仅心跳或仅 `[DONE]` 会按失败处理并撤回本轮提问；发送前会规整历史顺序与 20 条上限。

## 工作区与脚本

```sh
pnpm install --frozen-lockfile
pnpm docs:dev
pnpm docs:build
pnpm docs:publish
pnpm gateway:start
pnpm gateway:verify
pnpm dev:demos
pnpm build:demos
```

本地完整联调示例：

```sh
# 终端 1：启动 zephyr-ai-service（默认 127.0.0.1:8090）
# 终端 2：启动文档开发服务器
pnpm docs:dev
```

或使用生产构建与同源网关：

```sh
pnpm docs:build
pnpm gateway:start
# 打开 http://127.0.0.1:8080/ai-chat
```

`demos/` 是独立的 Vite + Vue 脚手架包，当前不参与 VitePress 文档站点构建或部署，但仍被根脚本 `dev:demos`、`build:demos`、`pnpm-workspace.yaml` 和 `pnpm-lock.yaml` 直接引用，因此保留以确保根脚本继续可用。
