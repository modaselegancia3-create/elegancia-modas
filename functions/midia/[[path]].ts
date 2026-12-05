// Entrega fotos e vídeos do site a partir da Cloudflare (R2).
// Arquivos antigos que ainda estão no Supabase são copiados para o R2 no primeiro acesso,
// e depois nunca mais saem do Supabase.
import { baseSupabase, responderR2, UM_ANO, type Env } from '../../funcoes-comum/r2'

type Ctx = { request: Request; params: { path?: string | string[] }; env: Env }

export const onRequest = async ({ request, params, env }: Ctx): Promise<Response> => {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Método não permitido', { status: 405 })
  const partes = Array.isArray(params.path) ? params.path : [params.path ?? '']
  const chave = partes.map((p) => decodeURIComponent(p)).join('/')
  if (!chave || chave.includes('..') || !/^[\w\-./]+$/.test(chave)) return new Response('Não encontrado', { status: 404 })
  const origem = `${baseSupabase(env)}/storage/v1/object/public/${chave}`

  // ---------- com R2 ----------
  if (env.MIDIA) {
    const obj = await env.MIDIA.get(chave, { range: request.headers, onlyIf: request.headers })
    if (obj) return responderR2(obj, request)

    // ainda não está no R2: copia do Supabase (uma vez só)
    const o = await fetch(origem)
    if (!o.ok) return new Response('Não encontrado', { status: 404 })
    const dados = await o.arrayBuffer()
    const tipo = o.headers.get('Content-Type') || 'application/octet-stream'
    await env.MIDIA.put(chave, dados, { httpMetadata: { contentType: tipo, cacheControl: `public, max-age=${UM_ANO}, immutable` } })
    const novo = await env.MIDIA.get(chave, { range: request.headers })
    if (novo) return responderR2(novo, request)
    return new Response(dados, { headers: { 'Content-Type': tipo, 'Cache-Control': `public, max-age=${UM_ANO}, immutable` } })
  }

  // ---------- sem R2 (ainda não ligado): usa o cache da Cloudflare na frente do Supabase ----------
  const url = new URL(request.url)
  const ch = new Request(`${url.origin}/midia/${chave}`, { method: 'GET' })
  const cache = (caches as unknown as { default: Cache }).default
  const range = request.headers.get('Range')
  const doCache = await cache.match(range ? new Request(ch.url, { headers: { Range: range } }) : ch)
  if (doCache) return doCache
  const o = await fetch(origem, { cf: { cacheEverything: true, cacheTtl: UM_ANO } } as RequestInit)
  if (!o.ok) return new Response('Não encontrado', { status: o.status === 400 ? 404 : o.status })
  const inteiro = new Response(o.body, o)
  inteiro.headers.set('Cache-Control', `public, max-age=${UM_ANO}, immutable`)
  inteiro.headers.set('Accept-Ranges', 'bytes')
  inteiro.headers.delete('Set-Cookie')
  try {
    await cache.put(ch, inteiro.clone())
    if (range) {
      const parcial = await cache.match(new Request(ch.url, { headers: { Range: range } }))
      if (parcial) return parcial
    }
  } catch {
    /* entrega direto */
  }
  return inteiro
}
