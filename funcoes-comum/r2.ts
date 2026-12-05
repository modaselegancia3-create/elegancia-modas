// Tipos mínimos do R2 (armazenamento de arquivos da Cloudflare)
export type R2Range = { offset?: number; length?: number; suffix?: number }
export type R2Obj = {
  size: number
  httpEtag: string
  range?: R2Range
  body?: ReadableStream
  writeHttpMetadata: (h: Headers) => void
}
export type R2Bucket = {
  get: (key: string, opts?: { range?: Headers; onlyIf?: Headers }) => Promise<R2Obj | null>
  head: (key: string) => Promise<R2Obj | null>
  put: (key: string, value: ArrayBuffer | ReadableStream, opts?: { httpMetadata?: { contentType?: string; cacheControl?: string } }) => Promise<unknown>
  delete: (key: string) => Promise<void>
}
export type Env = {
  MIDIA?: R2Bucket
  VITE_SUPABASE_URL?: string
  VITE_SUPABASE_ANON_KEY?: string
}
export const SUPABASE_PADRAO = 'https://zedphahdotsknjkmnnos.supabase.co'
export const UM_ANO = 31536000
export const baseSupabase = (env: Env) =>
  (env.VITE_SUPABASE_URL || SUPABASE_PADRAO).trim().replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '')

/** Responde com o arquivo do R2, aceitando pedidos de trecho (necessário para vídeo no iPhone). */
export function responderR2(obj: R2Obj, request: Request): Response {
  const h = new Headers()
  obj.writeHttpMetadata(h)
  h.set('etag', obj.httpEtag)
  h.set('Accept-Ranges', 'bytes')
  h.set('Cache-Control', `public, max-age=${UM_ANO}, immutable`)
  if (!obj.body) return new Response(null, { status: 304, headers: h })
  const pediuTrecho = request.headers.has('Range') && obj.range
  if (pediuTrecho && obj.range) {
    const r = obj.range
    let ini: number
    let fim: number
    if (r.suffix !== undefined) {
      ini = Math.max(0, obj.size - r.suffix)
      fim = obj.size - 1
    } else {
      ini = r.offset ?? 0
      fim = r.length !== undefined ? ini + r.length - 1 : obj.size - 1
    }
    h.set('Content-Range', `bytes ${ini}-${fim}/${obj.size}`)
    h.set('Content-Length', String(fim - ini + 1))
    return new Response(obj.body, { status: 206, headers: h })
  }
  h.set('Content-Length', String(obj.size))
  return new Response(obj.body, { status: 200, headers: h })
}
