#!/usr/bin/env node
import http from "node:http"
import https from "node:https"
import { createReadStream, existsSync, statSync } from "node:fs"
import { extname, resolve, sep } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const DEFAULT_HOST = "127.0.0.1"
const DEFAULT_PORT = 8080
const DEFAULT_UPSTREAM = "http://127.0.0.1:8090"
const REPO_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)))
const DEFAULT_STATIC_DIR = resolve(REPO_ROOT, "docs/.vitepress/dist")

const API_ROUTES = new Map([
  ["/api/providers", ["GET"]],
  ["/api/chat", ["POST"]],
  ["/api/rerank", ["POST"]]
])

const MIME_TYPES = new Map([
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".mjs", "text/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".svg", "image/svg+xml"],
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".gif", "image/gif"],
  [".webp", "image/webp"],
  [".ico", "image/x-icon"],
  [".woff2", "font/woff2"],
  [".woff", "font/woff"],
  [".txt", "text/plain; charset=utf-8"],
  [".xml", "application/xml; charset=utf-8"],
  [".map", "application/json; charset=utf-8"]
])

function parsePort(value, fallback) {
  if (value === undefined || value === "") return fallback
  const port = Number(value)
  return Number.isInteger(port) && port >= 0 && port <= 65535 ? port : fallback
}

function parseAllowedOrigins(raw) {
  return new Set(
    String(raw || "")
      .split(",")
      .map((origin) => origin.trim().replace(/\/$/, ""))
      .filter(Boolean)
  )
}

function normalizeUpstream(raw) {
  const upstream = new URL(raw || DEFAULT_UPSTREAM)
  if (upstream.protocol !== "http:" && upstream.protocol !== "https:") {
    throw new Error("ZEPHYR_AI_UPSTREAM must use http:// or https://")
  }
  return upstream
}

function getRequestOrigin(req) {
  const origin = req.headers.origin
  return typeof origin === "string" && origin ? origin.replace(/\/$/, "") : ""
}

function isSameOriginRequest(req, origin) {
  const forwardedProto = String(req.headers["x-forwarded-proto"] || "")
    .split(",")[0]
    .trim()
  const protocol = forwardedProto || (req.socket.encrypted ? "https" : "http")
  const forwardedHost = String(req.headers["x-forwarded-host"] || "")
    .split(",")[0]
    .trim()
  const host = forwardedHost || req.headers.host
  if (!host) return false

  try {
    return new URL(`${protocol}://${host}`).origin === origin
  } catch {
    return false
  }
}

function isAllowedApiRequest(req, origin, allowedOrigins) {
  if (origin) return allowedOrigins.has(origin) || isSameOriginRequest(req, origin)

  // 无 Origin 时只参考 Fetch Metadata。普通浏览器跨站 API 请求会被拦截，
  // 命令行或同源导航（none/same-origin）保持可用；不使用 Referer 作为 API 来源。
  const fetchSite = String(req.headers["sec-fetch-site"] || "")
    .trim()
    .toLowerCase()
  if (!fetchSite || fetchSite === "same-origin" || fetchSite === "none") return true
  return false
}

function buildCorsHeaders(source, methods) {
  if (!source) return {}
  return {
    "Access-Control-Allow-Origin": source,
    "Access-Control-Allow-Methods": [...methods, "OPTIONS"].join(", "),
    "Access-Control-Allow-Headers": "Content-Type, Accept",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin"
  }
}

function writeJson(res, status, payload, extraHeaders = {}) {
  const body = Buffer.from(JSON.stringify(payload))
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": String(body.length),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...extraHeaders
  })
  res.end(body)
}

function isInsideDir(rootDir, candidate) {
  return candidate === rootDir || candidate.startsWith(rootDir + sep)
}

function getFileStats(filePath) {
  try {
    return existsSync(filePath) ? statSync(filePath) : null
  } catch {
    return null
  }
}

function serveFile(req, res, filePath, stats, status = 200) {
  const extension = extname(filePath).toLowerCase()
  const isHtml = extension === ".html"
  const isAsset = filePath.includes(`${sep}assets${sep}`)
  const headers = {
    "Content-Type": MIME_TYPES.get(extension) || "application/octet-stream",
    "Content-Length": String(stats.size),
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": isAsset
      ? "public, max-age=31536000, immutable"
      : isHtml
        ? "no-cache"
        : "public, max-age=3600"
  }

  res.writeHead(status, headers)
  if (req.method === "HEAD") {
    res.end()
    return
  }

  const stream = createReadStream(filePath)
  stream.on("error", () => {
    if (!res.headersSent) writeJson(res, 500, { error: "internal_error" })
    else if (!res.writableEnded) res.destroy()
  })
  stream.pipe(res)
}

function serveStatic(req, res, staticDir, requestUrl) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    writeJson(
      res,
      405,
      { error: "method_not_allowed" },
      { Allow: "GET, HEAD" }
    )
    return
  }

  let decodedPath
  try {
    decodedPath = decodeURIComponent(requestUrl.pathname)
  } catch {
    writeJson(res, 400, { error: "invalid_path" })
    return
  }
  if (decodedPath.includes("\0")) {
    writeJson(res, 400, { error: "invalid_path" })
    return
  }

  const candidate = resolve(staticDir, decodedPath.replace(/^\/+/, ""))
  if (!isInsideDir(staticDir, candidate)) {
    writeJson(res, 403, { error: "forbidden_path" })
    return
  }

  const directStats = getFileStats(candidate)
  if (directStats?.isDirectory()) {
    if (!requestUrl.pathname.endsWith("/")) {
      res.writeHead(301, { Location: `${requestUrl.pathname}/${requestUrl.search}` })
      res.end()
      return
    }
    const indexPath = resolve(candidate, "index.html")
    const indexStats = getFileStats(indexPath)
    if (indexStats?.isFile()) {
      serveFile(req, res, indexPath, indexStats)
      return
    }
  } else if (directStats?.isFile()) {
    serveFile(req, res, candidate, directStats)
    return
  } else if (!extname(candidate)) {
    const htmlPath = `${candidate}.html`
    const htmlStats = getFileStats(htmlPath)
    if (htmlStats?.isFile()) {
      serveFile(req, res, htmlPath, htmlStats)
      return
    }

    const nestedIndex = getFileStats(resolve(candidate, "index.html"))
    if (nestedIndex?.isFile()) {
      res.writeHead(301, { Location: `${requestUrl.pathname}/${requestUrl.search}` })
      res.end()
      return
    }
  }

  const notFoundPath = resolve(staticDir, "404.html")
  const notFoundStats = getFileStats(notFoundPath)
  if (notFoundStats?.isFile()) {
    serveFile(req, res, notFoundPath, notFoundStats, 404)
    return
  }
  writeJson(res, 404, { error: "not_found" })
}

function proxyApi(req, res, upstream, source, allowedMethods) {
  const corsHeaders = buildCorsHeaders(source, allowedMethods)
  const upstreamBasePath = upstream.pathname.replace(/\/$/, "")
  const upstreamPath = `${upstreamBasePath}${req.url || ""}`
  const headers = {
    accept: typeof req.headers.accept === "string" ? req.headers.accept : "application/json"
  }
  if (typeof req.headers["content-type"] === "string") {
    headers["content-type"] = req.headers["content-type"]
  }
  if (typeof req.headers["content-length"] === "string") {
    headers["content-length"] = req.headers["content-length"]
  }

  const client = upstream.protocol === "https:" ? https : http
  const upstreamReq = client.request(
    {
      protocol: upstream.protocol,
      hostname: upstream.hostname,
      port: upstream.port || (upstream.protocol === "https:" ? 443 : 80),
      method: req.method,
      path: upstreamPath,
      headers
    },
    (upstreamRes) => {
      if (req.aborted || res.destroyed) {
        upstreamRes.destroy()
        return
      }

      const contentType = String(
        upstreamRes.headers["content-type"] || "application/octet-stream"
      )
      const isEventStream = contentType.toLowerCase().includes("text/event-stream")
      const responseHeaders = {
        ...corsHeaders,
        "Content-Type": contentType,
        "X-Content-Type-Options": "nosniff"
      }

      if (isEventStream) {
        responseHeaders["Cache-Control"] = "no-cache, no-transform"
        responseHeaders["X-Accel-Buffering"] = "no"
        responseHeaders.Connection = "keep-alive"
      } else {
        if (typeof upstreamRes.headers["cache-control"] === "string") {
          responseHeaders["Cache-Control"] = upstreamRes.headers["cache-control"]
        }
        if (typeof upstreamRes.headers["content-length"] === "string") {
          responseHeaders["Content-Length"] = upstreamRes.headers["content-length"]
        }
      }

      res.writeHead(upstreamRes.statusCode || 502, responseHeaders)
      if (isEventStream) {
        res.flushHeaders?.()
        res.socket?.setNoDelay(true)
      }

      let completed = false
      const fail = () => {
        if (completed) return
        completed = true
        upstreamRes.destroy()
        if (!res.writableEnded && !res.destroyed) res.destroy()
      }

      upstreamRes.on("aborted", fail)
      upstreamRes.on("error", fail)
      upstreamRes.on("close", () => {
        if (!upstreamRes.complete) fail()
      })
      upstreamRes.on("end", () => {
        if (upstreamRes.complete) completed = true
      })
      upstreamRes.pipe(res)
    }
  )

  upstreamReq.on("error", (error) => {
    if (req.aborted || res.destroyed) return
    console.error(`[gateway] upstream request error: ${error.code || error.message}`)
    if (!res.headersSent) {
      writeJson(res, 502, { error: "upstream_unavailable" }, corsHeaders)
    } else if (!res.writableEnded) {
      res.destroy()
    }
  })

  req.on("aborted", () => {
    if (!upstreamReq.destroyed) upstreamReq.destroy()
  })
  res.on("close", () => {
    if (!res.writableEnded && !upstreamReq.destroyed) upstreamReq.destroy()
  })

  if (req.method === "GET" || req.method === "HEAD") {
    upstreamReq.end()
  } else {
    req.pipe(upstreamReq)
  }
}

export function createGateway(options = {}) {
  const upstream = normalizeUpstream(options.upstream ?? process.env.ZEPHYR_AI_UPSTREAM)
  const staticDir = resolve(
    options.staticDir ?? process.env.ZEPHYR_AI_STATIC_DIR ?? DEFAULT_STATIC_DIR
  )
  const allowedOrigins = parseAllowedOrigins(
    options.allowedOrigins ?? process.env.ZEPHYR_AI_ALLOWED_ORIGINS
  )

  return http.createServer((req, res) => {
    try {
      const requestUrl = new URL(req.url || "/", "http://localhost")
      const pathname = requestUrl.pathname
      if (pathname.startsWith("/api/")) {
        const origin = getRequestOrigin(req)
        if (!isAllowedApiRequest(req, origin, allowedOrigins)) {
          writeJson(res, 403, { error: "forbidden_origin" })
          return
        }

        const allowedMethods = API_ROUTES.get(pathname)
        if (allowedMethods) {
          const corsHeaders = buildCorsHeaders(origin, allowedMethods)
          if (req.method === "OPTIONS") {
            res.writeHead(204, { ...corsHeaders, "Content-Length": "0" })
            res.end()
            return
          }
          if (!req.method || !allowedMethods.includes(req.method)) {
            writeJson(
              res,
              405,
              { error: "method_not_allowed" },
              {
                ...corsHeaders,
                Allow: [...allowedMethods, "OPTIONS"].join(", ")
              }
            )
            return
          }
          proxyApi(req, res, upstream, origin, allowedMethods)
          return
        }

        writeJson(res, 404, { error: "not_found" })
        return
      }

      serveStatic(req, res, staticDir, requestUrl)
    } catch (error) {
      console.error(`[gateway] request handling error: ${error.message}`)
      if (!res.headersSent) writeJson(res, 500, { error: "internal_error" })
      else if (!res.writableEnded) res.destroy()
    }
  })
}

export async function startGateway(options = {}) {
  const server = createGateway(options)
  const host = options.host ?? process.env.HOST ?? DEFAULT_HOST
  const port = parsePort(options.port ?? process.env.PORT, DEFAULT_PORT)

  await new Promise((resolvePromise, rejectPromise) => {
    const onError = (error) => rejectPromise(error)
    server.once("error", onError)
    server.listen(port, host, () => {
      server.off("error", onError)
      resolvePromise()
    })
  })
  return server
}

const isMain =
  Boolean(process.argv[1]) &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url

if (isMain) {
  try {
    const server = await startGateway()
    const address = server.address()
    const upstream = normalizeUpstream(process.env.ZEPHYR_AI_UPSTREAM)
    const staticDir = resolve(process.env.ZEPHYR_AI_STATIC_DIR || DEFAULT_STATIC_DIR)
    const port = typeof address === "object" && address ? address.port : DEFAULT_PORT
    console.log(`[gateway] listening on http://${process.env.HOST || DEFAULT_HOST}:${port}`)
    console.log(`[gateway] upstream ${upstream.protocol}//${upstream.host}${upstream.pathname.replace(/\/$/, "")}`)
    console.log(`[gateway] static ${staticDir}`)

    const shutdown = () => {
      server.close(() => process.exit(0))
      server.closeAllConnections?.()
    }
    process.once("SIGINT", shutdown)
    process.once("SIGTERM", shutdown)
  } catch (error) {
    console.error(`[gateway] failed to start: ${error.message}`)
    process.exit(1)
  }
}
