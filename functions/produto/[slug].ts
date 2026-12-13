// Página da peça: pede ao navegador a foto principal logo no começo e já manda as configurações.
import { attr, dadosScript, injetar, lerSupabase, obterDados, type Ctx } from '../../funcoes-comum/inicial'

type CtxPeca = Ctx & { params: { slug?: string | string[] } }

export const onRequestGet = async ({ env, next, waitUntil, params }: CtxPeca): Promise<Response> => {
  const resp = await next()
  if (!(resp.headers.get('content-type') ?? '').includes('text/html')) return resp
  try {
    const slug = String(Array.isArray(params.slug) ? params.slug[0] : params.slug ?? '')
    if (!/^[a-z0-9-]{1,120}$/.test(slug)) return resp
    const [dados, peca] = await Promise.all([
      obterDados(env, waitUntil),
      lerSupabase(env, `produtos?select=fotos:produto_fotos(url,ordem)&slug=eq.${slug}&ativo=eq.true&limit=1`),
    ])
    const fotos = Array.isArray(peca) ? [...(peca[0]?.fotos ?? [])].sort((a: any, b: any) => a.ordem - b.ordem) : []
    let head = fotos[0]?.url ? `<link rel="preload" as="image" href="${attr(fotos[0].url)}" fetchpriority="high" />` : ''
    if (dados) head += dadosScript({ config: dados.config })
    return head ? injetar(resp, head) : resp
  } catch (e) {
    console.error('peca', e)
    return resp
  }
}
