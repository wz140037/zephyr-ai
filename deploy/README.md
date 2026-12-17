# 同源网关部署与验证

仓库交付 `deploy/gateway.mjs` 作为可版本化的同源网关。它只使用 Node.js 20+ 内置模块，无额外依赖，负责：

- 托管 `docs/.vitepress/dist` 静态产物，保持 `/ai-chat` 等 clean URL。静态 GET/HEAD 不受外部 Referer 或 Sec-Fetch-Site 影响，外部站点跳转进入首页和 `/ai-chat` 正常返回 200。
- 将 `GET /api/providers`、`POST /api/chat`、`POST /api/rerank` 透传到 `ZEPHYR_AI_UPSTREAM`。
- SSE 响应逐块刷出并禁用中间层缓冲，不缓存，不读取或注入任何模型密钥。
- 仅对 `/api/*` 做来源校验。优先校验 `Origin`，无 `Origin` 时参考 `Sec-Fetch-Site`，拒绝跨站与同站跨源 Fetch Metadata 请求，不使用普通导航 `Referer` 作为 API 来源。同源或 `ZEPHYR_AI_ALLOWED_ORIGINS` 白名单 Origin 正常放行，`OPTIONS` 预检返回 204。
- 上游中途断开时销毁客户端响应，客户端取消时同步销毁上游请求，避免页面永久停在“思考中”。

历史 `deploy/cloudflare-worker.js` 只代理 DeepSeek 且不支持 `GET /api/providers` 与 `/api/rerank`，已移除，避免误用于当前契约。

## 配置

参见 `deploy/gateway.env.example`。

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | 网关监听地址，默认仅回环，不直接暴露公网端口 |
| `PORT` | `8080` | 网关监听端口 |
| `ZEPHYR_AI_UPSTREAM` | `http://127.0.0.1:8090` | `zephyr-ai-service` 地址，必须可从网关主机访问 |
| `ZEPHYR_AI_STATIC_DIR` | 仓库内 `docs/.vitepress/dist` | VitePress 生产构建目录 |
| `ZEPHYR_AI_ALLOWED_ORIGINS` | 空 | 额外允许的跨域 API Origin，逗号分隔；同源请求始终允许 |

模型密钥只保存在 `zephyr-ai-service/config/local.yaml`，不要写入前端、网关环境变量或静态构建。

## 本地验证

```sh
pnpm gateway:verify
pnpm docs:build
pnpm gateway:start
```

`pnpm gateway:verify` 会启动临时 mock 上游与临时网关，覆盖 Origin/OPTIONS、跨站 API 403、外部 Referer 静态导航、三个接口、SSE 非缓冲、上游中断传播、客户端取消传播和静态 clean URL，并在结束后清理临时服务与文件。

PowerShell 临时指定配置示例：

```powershell
$env:ZEPHYR_AI_UPSTREAM = "http://127.0.0.1:8090"
$env:HOST = "127.0.0.1"
$env:PORT = "8080"
pnpm gateway:start
```

## 生产部署步骤

1. 在构建环境执行 `pnpm install --frozen-lockfile` 与 `pnpm docs:build`。
2. 将仓库或构建产物部署到运行 Node.js 20+ 的主机，确保 `zephyr-ai-service` 在网关配置的 `ZEPHYR_AI_UPSTREAM` 地址可达。
3. 按实际环境设置 `HOST`、`PORT`、`ZEPHYR_AI_UPSTREAM`、`ZEPHYR_AI_STATIC_DIR`，用进程管理器启动 `node deploy/gateway.mjs`。网关默认只监听 `127.0.0.1:8080`，不要直接映射到公网端口，也不要绕过外层代理直接暴露端口。若在容器网络内需要监听 `0.0.0.0`，必须保证该端口仅容器内网可达且不发布到宿主机公网接口。
4. 在公网入口配置 HTTPS 反向代理，只开放 80/443，并把静态与 API 流量转发到网关。最外层代理必须无条件覆盖或清理 `X-Forwarded-Host` 与 `X-Forwarded-Proto`，禁止原样透传客户端提供的值，避免伪造同源信息绕过 API 来源校验。示例 Nginx：

```nginx
server {
    listen 80;
    server_name ai.example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name ai.example.com;
    # ssl_certificate / ssl_certificate_key 按实际证书配置

    location /api/ {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header X-Forwarded-Host $host;
        proxy_set_header X-Forwarded-Port 443;
        proxy_set_header Connection "";
        proxy_buffering off;
        proxy_request_buffering off;
        proxy_cache off;
        proxy_read_timeout 300s;
    }

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header X-Forwarded-Host $host;
        proxy_set_header X-Forwarded-Port 443;
        proxy_set_header Connection "";
    }
}
```

说明：以上 `proxy_set_header` 会覆盖客户端传入的同名头。不要使用 `$http_x_forwarded_host`、`$http_x_forwarded_proto` 透传客户端值。若前面还有 CDN，需要在 CDN 与最外层 Nginx 同时覆盖这些头。

5. 部署后在目标域名验收：

```sh
# 静态入口允许外部来源导航
curl -I -H 'Referer: https://github.com/' https://<你的域名>/
curl -I -H 'Referer: https://www.google.com/' https://<你的域名>/ai-chat
# API 可用且跨站来源被拒绝
curl -i https://<你的域名>/api/providers
curl -i -H 'Origin: https://evil.example' https://<你的域名>/api/providers
# SSE 应逐帧返回
curl -N -X POST https://<你的域名>/api/chat \
  -H 'Content-Type: application/json' \
  -d '{"provider":"local","messages":[{"role":"user","content":"你好"}],"stream":true}'
```

确认外部 Referer 的 `/` 与 `/ai-chat` 返回 200，`/api/providers` 返回 200，跨站 Origin 返回 403，`/api/chat` 逐帧返回 SSE 而非整段等待，浏览器静态页与 API 使用同一 HTTPS 域名。

## 发布边界

根脚本 `docs:publish` 只把 `docs/.vitepress/dist` 静态产物发布到 GitHub Pages，不包含 API 网关。仅执行静态发布会复现 `/api/*` 404/405，必须在目标生产环境实际部署同源网关或等价反代后再开放对话功能。当前仓库不包含生产域名部署凭据，上线切换由运维环境完成。
