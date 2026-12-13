// Entrega fotos e vídeos do site a partir da Cloudflare (R2).
// Arquivos antigos que ainda estão no Supabase são copiados para o R2 no primeiro acesso,
// e depois nunca mais saem do Supabase.
import { baseSupabase, responderR2, UM_ANO, type Env } from '../../funcoes-comum/r2'

type Ctx = { request: Request; params: { path?: string | string[] }; env: Env; waitUntil: (p: Promise<unknown>) => void }
declare class FixedLengthStream {
  constructor(n: number)
  readable: ReadableStream
  writable: WritableStream
}

export const onRequest = async ({ request, params, env, waitUntil }: Ctx): Promise<Response> => {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Método não permitido', { status: 405 })
  const partes = Array.isArray(params.path) ? params.path : [params.path ?? '']
  const chave = partes.map((p) => decodeURIComponent(p)).join('/')
  if (!chave || chave.includes('..') || !/^[\w\-./]+$/.test(chave)) return new Response('Não encontrado', { status: 404 })
  const origem = `${baseSupabase(env)}/storage/v1/object/public/${chave}`

  // cache da Cloudflare (perto da cliente): depois da 1ª vez a foto sai direto dali
  const borda = (globalThis as any).caches?.default as { match: (k: string) => Promise<Response | undefined>; put: (k: string, r: Response) => Promise<void> } | undefined
  const pedidoInteiro = request.method === 'GET' && !request.headers.has('Range') && !request.headers.has('If-None-Match') && !request.headers.has('If-Modified-Since')
  if (borda && pedidoInteiro) {
    const guardado = await borda.match(request.url)
    if (guardado) return guardado
  }

  // ---------- com R2 ----------
  if (env.MIDIA) {
    const obj = await env.MIDIA.get(chave, { range: request.headers, onlyIf: request.headers })
    if (obj) {
      const resp = responderR2(obj, request)
      if (borda && pedidoInteiro && resp.status === 200) waitUntil(borda.put(request.url, resp.clone()))
      return resp
    }

    // Ainda não está no R2: entrega direto do Supabase (respeitando o trecho pedido, que o
    // iPhone exige para vídeo) e, em segundo plano, copia o arquivo inteiro para o R2.
    const cabec = new Headers()
    const range = request.headers.get('Range')
    if (range) cabec.set('Range', range)
    const o = await fetch(origem, { headers: cabec })
    if (!o.ok && o.status !== 206) return new Response('Não encontrado', { status: 404 })

    const midia = env.MIDIA
    waitUntil(
      (async () => {
        try {
          if (await midia.head(chave)) return
          const inteiro = await fetch(origem)
          const tam = Number(inteiro.headers.get('Content-Length') || 0)
          if (!inteiro.ok || !inteiro.body || !tam) return
          const tipo = inteiro.headers.get('Content-Type') || 'application/octet-stream'
          const { readable, writable } = new FixedLengthStream(tam)
          const copia = inteiro.body.pipeTo(writable)
          await midia.put(chave, readable, { httpMetadata: { contentType: tipo, cacheControl: `public, max-age=${UM_ANO}, immutable` } })
          await copia
        } catch (e) {
          console.error('copiar para o R2', chave, e)
        }
      })(),
    )

    const h = new Headers()
    for (const k of ['Content-Type', 'Content-Length', 'Content-Range', 'ETag', 'Last-Modified']) {
      const v = o.headers.get(k)
      if (v) h.set(k, v)
    }
    h.set('Accept-Ranges', 'bytes')
    h.set('Cache-Control', 'public, max-age=300')
    return new Response(o.body, { status: o.status, headers: h })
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
