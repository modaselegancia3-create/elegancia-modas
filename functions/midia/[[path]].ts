// Entrega as fotos e vídeos do Supabase pelo cache da Cloudflare.
// Cada arquivo sai do Supabase uma vez e depois é servido pela Cloudflare (tráfego grátis),
// o que evita estourar o limite de tráfego do plano gratuito do Supabase.
const SUPABASE_PADRAO = 'https://zedphahdotsknjkmnnos.supabase.co'
const UM_ANO = 31536000

type Ctx = {
  request: Request
  params: { path?: string | string[] }
  env: Record<string, string | undefined>
  waitUntil: (p: Promise<unknown>) => void
}

export const onRequest = async ({ request, params, env }: Ctx): Promise<Response> => {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Método não permitido', { status: 405 })
  const partes = Array.isArray(params.path) ? params.path : [params.path ?? '']
  const caminho = partes.map((p) => encodeURIComponent(decodeURIComponent(p))).join('/')
  if (!caminho || caminho.includes('..')) return new Response('Não encontrado', { status: 404 })

  const base = (env.VITE_SUPABASE_URL || SUPABASE_PADRAO).replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '')
  const origem = `${base}/storage/v1/object/public/${caminho}`

  const url = new URL(request.url)
  const chave = new Request(`${url.origin}/midia/${caminho}`, { method: 'GET' })
  const cache = (caches as unknown as { default: Cache }).default
  const range = request.headers.get('Range')

  // 1) já está no cache da Cloudflare? (o cache responde sozinho a pedidos de trecho do vídeo)
  let resp = await cache.match(range ? new Request(chave.url, { headers: { Range: range } }) : chave)
  if (resp) return resp

  // 2) busca o arquivo inteiro no Supabase uma única vez e guarda no cache
  const o = await fetch(origem, { cf: { cacheEverything: true, cacheTtl: UM_ANO } } as RequestInit)
  if (!o.ok) return new Response('Não encontrado', { status: o.status === 400 ? 404 : o.status })
  const inteiro = new Response(o.body, o)
  inteiro.headers.set('Cache-Control', `public, max-age=${UM_ANO}, immutable`)
  inteiro.headers.set('Accept-Ranges', 'bytes')
  inteiro.headers.delete('Set-Cookie')
  try {
    await cache.put(chave, inteiro.clone())
    if (range) {
      const parcial = await cache.match(new Request(chave.url, { headers: { Range: range } }))
      if (parcial) return parcial
    }
  } catch {
    /* sem cache neste ponto: entrega direto */
  }
  return inteiro
}
