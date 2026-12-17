import MarkdownIt from "markdown-it"

// html:false 不解析原始 HTML，避免注入；linkify 自动识别链接。
const md = new MarkdownIt({ html: false, linkify: true, breaks: true })

// 只放行安全协议，挡掉 javascript: 之类。
md.validateLink = (url: string) => /^(https?:|mailto:|#|\/)/i.test(url)

/** 渲染 AI 回答的 Markdown。 */
export function renderMarkdown(text: string): string {
  return md.render(text || "")
}
