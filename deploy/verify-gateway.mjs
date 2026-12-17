import assert from "node:assert/strict"
import http from "node:http"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { startGateway } from "./gateway.mjs"

function listen(server, host = "127.0.0.1") {
  return new Promise((resolvePromise, rejectPromise) => {
    server.once("error", rejectPromise)
    server.listen(0, host, () => resolvePromise())
  })
}

async function closeServer(server) {
  if (!server) return
  server.closeAllConnections?.()
  await new Promise((resolvePromise) => {
    if (!server.listening) {
      resolvePromise()
      return
    }
    server.close(() => resolvePromise())
  })
}

async function waitFor(predicate, timeoutMs = 1500) {
  const started = Date.now()
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) return false
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 20))
  }
  return true
}

const checks = []
function pass(name, detail = "") {
  checks.push(name)
  console.log(`PASS ${name}${detail ? ` - ${detail}` : ""}`)
}

const events = {
  providersHeaders: null,
  chatRequests: [],
  slowCancelObserved: false
}

const upstream = http.createServer((req, res) => {
  if (req.method === "GET" && req.url === "/api/providers") {
    events.providersHeaders = req.headers
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" })
    res.end(
      JSON.stringify({
        default: "local",
        providers: [
          {
            id: "local",
            label: "本地",
            badge: "Qwen3-4B",
            kind: "local",
            model: "qwen3-4b",
            available: true
          },
          {
            id: "deepseek",
            label: "DeepSeek",
            badge: "官方",
            kind: "official",
            model: "deepseek-chat",
            available: true
          }
        ]
      })
    )
    return
  }

  if (req.method === "POST" && req.url === "/api/chat") {
    let raw = ""
    req.on("data", (chunk) => {
      raw += chunk
    })
    req.on("end", () => {
      let payload = {}
      try {
        payload = JSON.parse(raw || "{}")
      } catch {
        payload = {}
      }
      events.chatRequests.push(payload)
      const last = Array.isArray(payload.messages)
        ? payload.messages[payload.messages.length - 1]
        : null
      const content = last && typeof last.content === "string" ? last.content : ""

      if (content === "abort-midstream") {
        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache"
        })
        res.flushHeaders()
        res.write('data: {"delta":"partial","done":false}\n\n')
        setTimeout(() => res.socket?.destroy(), 40)
        return
      }

      if (content === "slow-cancel") {
        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache"
        })
        res.flushHeaders()
        res.write('data: {"delta":"slow","done":false}\n\n')
        const timer = setInterval(() => res.write(": keep-alive\n\n"), 80)
        res.on("close", () => {
          clearInterval(timer)
          events.slowCancelObserved = true
        })
        return
      }

      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache"
      })
      res.flushHeaders()
      const chunks = [
        'data: {"delta":"A","done":false}\n\n',
        'data: {"delta":"B","done":false}\n\n',
        'data: {"delta":"","done":true,"provider":"local","model":"qwen3-4b","timing":{"total_ms":120,"first_token_ms":20}}\n\n',
        "data: [DONE]\n\n"
      ]
      let index = 0
      res.write(chunks[index++])
      const timer = setInterval(() => {
        if (index < chunks.length) {
          res.write(chunks[index++])
          return
        }
        clearInterval(timer)
        res.end()
      }, 60)
      res.on("close", () => clearInterval(timer))
    })
    return
  }

  if (req.method === "POST" && req.url === "/api/rerank") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" })
    res.end(JSON.stringify({ results: [{ index: 0, score: 0.99 }] }))
    return
  }

  res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" })
  res.end(JSON.stringify({ error: "not_found" }))
})

let gateway
let staticDir

try {
  await listen(upstream)
  const upstreamPort = upstream.address().port

  staticDir = await mkdtemp(join(tmpdir(), "zephyr-gateway-"))
  await writeFile(join(staticDir, "ai-chat.html"), "<!doctype html><title>Gateway</title><p>AI chat static</p>")
  await writeFile(join(staticDir, "index.html"), "<!doctype html><title>Gateway Home</title><p>Home</p>")

  gateway = await startGateway({
    host: "127.0.0.1",
    port: 0,
    upstream: `http://127.0.0.1:${upstreamPort}`,
    staticDir,
    allowedOrigins: "https://allowed.example"
  })
  const gatewayPort = gateway.address().port
  const base = `http://127.0.0.1:${gatewayPort}`

  const preflightAllowed = await fetch(`${base}/api/chat`, {
    method: "OPTIONS",
    headers: {
      Origin: "https://allowed.example",
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "content-type"
    }
  })
  assert.equal(preflightAllowed.status, 204)
  assert.equal(preflightAllowed.headers.get("access-control-allow-origin"), "https://allowed.example")
  assert.match(preflightAllowed.headers.get("access-control-allow-methods") || "", /POST/)
  assert.match(preflightAllowed.headers.get("access-control-allow-headers") || "", /Content-Type/i)
  pass("OPTIONS allowed origin", "204 + CORS headers")

  const preflightSameOrigin = await fetch(`${base}/api/providers`, {
    method: "OPTIONS",
    headers: { Origin: base, "Access-Control-Request-Method": "GET" }
  })
  assert.equal(preflightSameOrigin.status, 204)
  assert.equal(preflightSameOrigin.headers.get("access-control-allow-origin"), base)
  pass("OPTIONS same-origin", "204")

  const preflightDenied = await fetch(`${base}/api/chat`, {
    method: "OPTIONS",
    headers: { Origin: "https://evil.example", "Access-Control-Request-Method": "POST" }
  })
  assert.equal(preflightDenied.status, 403)
  pass("Origin denial", "cross-origin rejected with 403")

  const providersResponse = await fetch(`${base}/api/providers`, {
    headers: {
      Authorization: "Bearer client-secret",
      Cookie: "session=client-cookie"
    }
  })
  assert.equal(providersResponse.status, 200)
  const providersPayload = await providersResponse.json()
  assert.equal(providersPayload.default, "local")
  assert.equal(providersPayload.providers.length, 2)
  assert.equal(events.providersHeaders.authorization, undefined)
  assert.equal(events.providersHeaders.cookie, undefined)
  pass("GET /api/providers", "proxied without forwarding client credentials")

  const methodDenied = await fetch(`${base}/api/chat`, { method: "GET" })
  assert.equal(methodDenied.status, 405)
  assert.match(methodDenied.headers.get("allow") || "", /POST/)
  pass("Method guard", "405 + Allow")

  const chatCountBeforeDenied = events.chatRequests.length
  const deniedByOrigin = await fetch(`${base}/api/providers`, {
    headers: { Origin: "https://example.com" }
  })
  assert.equal(deniedByOrigin.status, 403)
  const deniedByFetchSite = await fetch(`${base}/api/providers`, {
    headers: {
      Referer: "https://github.com/",
      "Sec-Fetch-Site": "cross-site",
      "Sec-Fetch-Mode": "cors"
    }
  })
  assert.equal(deniedByFetchSite.status, 403)
  const deniedChat = await fetch(`${base}/api/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "https://example.com"
    },
    body: JSON.stringify({
      provider: "local",
      messages: [{ role: "user", content: "cross-site must not pass" }],
      stream: true
    })
  })
  assert.equal(deniedChat.status, 403)
  assert.equal(events.chatRequests.length, chatCountBeforeDenied)
  pass("Cross-site API denial", "Origin and Sec-Fetch-Site rejected with 403")

  const sameOriginMetadata = await fetch(`${base}/api/providers`, {
    headers: { "Sec-Fetch-Site": "same-origin" }
  })
  assert.equal(sameOriginMetadata.status, 200)
  pass("Same-origin Fetch Metadata", "200 without Origin")

  const streamStartedAt = Date.now()
  const streamResponse = await fetch(`${base}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      provider: "local",
      messages: [{ role: "user", content: "stream" }],
      stream: true
    })
  })
  assert.equal(streamResponse.status, 200)
  assert.match(streamResponse.headers.get("content-type") || "", /text\/event-stream/)
  assert.equal(streamResponse.headers.get("x-accel-buffering"), "no")
  const decoder = new TextDecoder()
  const streamReader = streamResponse.body.getReader()
  let streamText = ""
  let firstChunkAt = 0
  let lastChunkAt = 0
  while (true) {
    const { done, value } = await streamReader.read()
    if (done) break
    if (!firstChunkAt) firstChunkAt = Date.now()
    lastChunkAt = Date.now()
    streamText += decoder.decode(value, { stream: true })
  }
  assert.match(streamText, /"delta":"A"/)
  assert.match(streamText, /"done":true/)
  assert.match(streamText, /\[DONE\]/)
  assert.ok(
    lastChunkAt - firstChunkAt >= 100,
    `SSE appears buffered: span=${lastChunkAt - firstChunkAt}ms`
  )
  pass(
    "POST /api/chat SSE",
    `unbuffered chunks over ${lastChunkAt - firstChunkAt}ms`
  )

  const abortResponse = await fetch(`${base}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      provider: "local",
      messages: [{ role: "user", content: "abort-midstream" }],
      stream: true
    })
  })
  assert.equal(abortResponse.status, 200)
  const abortReader = abortResponse.body.getReader()
  let partial = ""
  let clientSawAbort = false
  try {
    while (true) {
      const { done, value } = await abortReader.read()
      if (done) break
      partial += decoder.decode(value, { stream: true })
    }
  } catch {
    clientSawAbort = true
  }
  assert.ok(clientSawAbort, "upstream mid-stream abort must reject the client stream")
  assert.match(partial, /partial/)
  pass("Upstream abort propagation", "client sees terminated stream")

  const cancelController = new AbortController()
  const cancelResponse = await fetch(`${base}/api/chat`, {
    method: "POST",
    signal: cancelController.signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      provider: "local",
      messages: [{ role: "user", content: "slow-cancel" }],
      stream: true
    })
  })
  const cancelReader = cancelResponse.body.getReader()
  const firstCancelChunk = await cancelReader.read()
  assert.equal(firstCancelChunk.done, false)
  cancelController.abort()
  const cancelPropagated = await waitFor(() => events.slowCancelObserved)
  assert.ok(cancelPropagated, "client abort should destroy upstream request")
  pass("Client abort propagation", "upstream connection closed")

  const rerankResponse = await fetch(`${base}/api/rerank`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query: "q", documents: ["a"], top_n: 1 })
  })
  assert.equal(rerankResponse.status, 200)
  const rerankPayload = await rerankResponse.json()
  assert.equal(rerankPayload.results[0].score, 0.99)
  pass("POST /api/rerank", "200 JSON")

  const staticRoute = await fetch(`${base}/ai-chat`)
  assert.equal(staticRoute.status, 200)
  assert.match(await staticRoute.text(), /AI chat static/)
  const homeRoute = await fetch(`${base}/`)
  assert.equal(homeRoute.status, 200)
  assert.match(await homeRoute.text(), /Gateway Home/)
  pass("Static clean URL", "/ai-chat and / served from dist")

  const externalReferers = [
    "https://github.com/wz140037/zephyr-ai",
    "https://www.google.com/",
    "https://example.com/article"
  ]
  for (const referer of externalReferers) {
    for (const pathname of ["/", "/ai-chat"]) {
      const navigation = await fetch(`${base}${pathname}`, {
        headers: {
          Referer: referer,
          "Sec-Fetch-Site": "cross-site",
          "Sec-Fetch-Mode": "navigate",
          "Sec-Fetch-Dest": "document"
        }
      })
      assert.equal(navigation.status, 200, `${pathname} blocked for Referer ${referer}`)
      const html = await navigation.text()
      assert.match(html, pathname === "/" ? /Gateway Home/ : /AI chat static/)

      const headNavigation = await fetch(`${base}${pathname}`, {
        method: "HEAD",
        headers: {
          Referer: referer,
          "Sec-Fetch-Site": "cross-site",
          "Sec-Fetch-Mode": "navigate",
          "Sec-Fetch-Dest": "document"
        }
      })
      assert.equal(headNavigation.status, 200, `HEAD ${pathname} blocked for Referer ${referer}`)
    }
  }
  pass(
    "External Referer static navigation",
    "github/google/example Referer return 200 for / and /ai-chat GET/HEAD"
  )

  console.log(`\nGateway verification passed: ${checks.length} checks, total ${Date.now() - streamStartedAt}ms stream test window`)
} catch (error) {
  console.error("\nGateway verification failed:", error)
  process.exitCode = 1
} finally {
  await closeServer(gateway)
  await closeServer(upstream)
  if (staticDir) await rm(staticDir, { recursive: true, force: true })
}
