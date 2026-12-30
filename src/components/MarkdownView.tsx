import { useMemo } from 'react'
import DOMPurify from 'dompurify'
import { marked } from 'marked'

marked.setOptions({
  breaks: true,
  gfm: true,
})

export function MarkdownView({ content }: { content: string }) {
  const html = useMemo(() => {
    const safe = typeof content === 'string' ? content : String(content ?? '')
    const rendered = marked.parse(safe) as string
    const sanitized = DOMPurify.sanitize(rendered, {
      USE_PROFILES: { html: true },
      FORBID_TAGS: ['style', 'iframe', 'object', 'embed', 'form', 'input', 'textarea', 'button'],
      FORBID_ATTR: ['style', 'onerror', 'onload', 'onclick'],
      ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto):|\/|#|[^a-z]|[a-z+.-]+(?:[^a-z+.-:]|$))/i,
    })
    return sanitized
      .replace(/<table>/g, '<div class="md-table-wrap"><table>')
      .replace(/<\/table>/g, '</table></div>')
  }, [content])

  return (
    <div
      className="md-content"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}
