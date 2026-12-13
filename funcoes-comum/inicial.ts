// Ajuda as páginas a já virem com os dados da loja junto do HTML (aparecem mais rápido).
import { baseSupabase, type Env } from './r2'

export type Ctx = { request: Request; env: Env; next: () => Promise<Response>; waitUntil: (p: Promise<unknown>) => void }
export type Dados = { config: Record<string, any> | null; banners: Record<string, any>[] }
declare const caches: { default: { match: (k: string) => Promise<Response | undefined>; put: (k: string, r: Response) => Promise<void> } }
declare class HTMLRewriter {
  on(sel: string, h: { element: (e: { append: (c: string, o: { html: boolean }) => void }) => void }): HTMLRewriter
  transform(r: Response): Response
}

const CHAVE = 'https://cache.interno/elegancia/inicial-v1'

export async function obterDados(env: Env, waitUntil: Ctx['waitUntil']): Promise<Dados | null> {
  const cache = caches.default
  const guardado = await cache.match(CHAVE)
  if (guardado) return guardado.json()
  const anon = env.VITE_SUPABASE_ANON_KEY?.trim()
  if (!anon) return null
  const base = baseSupabase(env)
  const h = { apikey: anon, Authorization: `Bearer ${anon}` }
  const ler = (q: string) => fetch(`${base}/rest/v1/${q}`, { headers: h }).then((r) => (r.ok ? r.json() : null))
  const [cfg, banners] = await Promise.all([ler('configuracoes?select=*&id=eq.1'), ler('banners?select=*&ativo=eq.true&order=ordem.asc')])
  if (!Array.isArray(cfg) || !Array.isArray(banners)) return null
  // fotos do Supabase passam pelo /midia (Cloudflare), igual o site faz
  const txt = JSON.stringify({ config: cfg[0] ?? null, banners }).split(`${base}/storage/v1/object/public/`).join('/midia/')
  // guarda por 60s: mudanças feitas no painel aparecem em até 1 minuto na primeira tela
  waitUntil(cache.put(CHAVE, new Response(txt, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60' } })))
  return JSON.parse(txt)
}

export const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

export function preloadCapa(d: Dados): string {
  const c = d.config ?? {}
  let mobile: string | null = null
  let desk: string | null = null
  const b = d.banners[0]
  if (c.banners_ativo !== false && b) {
    desk = b.foto_url || b.foto_mobile_url
    mobile = b.foto_mobile_url || b.foto_url
  } else if (c.capa_foto_url || c.capa_foto_mobile_url) {
    desk = c.capa_foto_url || c.capa_foto_mobile_url
    mobile = c.capa_foto_mobile_url || c.capa_foto_url
  }
  if (!mobile && !desk) return ''
  const link = (u: string, media?: string) =>
    `<link rel="preload" as="image" href="${attr(u)}" fetchpriority="high"${media ? ` media="${media}"` : ''} />`
  return mobile === desk ? link(mobile!) : link(mobile!, '(max-width: 767px)') + link(desk!, '(min-width: 768px)')
}


export async function lerSupabase(env: Env, q: string): Promise<any> {
  const anon = env.VITE_SUPABASE_ANON_KEY?.trim()
  if (!anon) return null
  const base = baseSupabase(env)
  const r = await fetch(`${base}/rest/v1/${q}`, { headers: { apikey: anon, Authorization: `Bearer ${anon}` } })
  if (!r.ok) return null
  return JSON.parse((await r.text()).split(`${base}/storage/v1/object/public/`).join('/midia/'))
}

/** Coloca no <head> os pré-carregamentos e os dados, e devolve o HTML. */
export function injetar(resp: Response, head: string): Response {
  const saida = new HTMLRewriter()
    .on('head', {
      element(e) {
        e.append(head, { html: true })
      },
    })
    .transform(resp)
  const h = new Headers(saida.headers)
  h.set('Cache-Control', 'no-cache')
  return new Response(saida.body, { status: saida.status, headers: h })
}

export const dadosScript = (d: unknown) => `<script>window.__INICIAL=${JSON.stringify(d).replace(/</g, '\\u003c')}</script>`
