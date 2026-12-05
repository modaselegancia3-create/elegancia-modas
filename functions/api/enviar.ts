// Recebe fotos e vídeos do painel e guarda no R2 da Cloudflare.
// Só aceita quem está logado no painel como administradora.
import { baseSupabase, UM_ANO, type Env } from '../../funcoes-comum/r2'

type Ctx = { request: Request; env: Env }
const LIMITE = 95 * 1024 * 1024
const TIPOS: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', mp4: 'video/mp4', mov: 'video/quicktime', m4v: 'video/x-m4v', webm: 'video/webm' }
const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'Content-Type': 'application/json' } })

export const onRequestPost = async ({ request, env }: Ctx): Promise<Response> => {
  if (!env.MIDIA) return json({ erro: 'R2 não ligado' }, 503)

  // confere se é administradora (o próprio Supabase valida o login)
  const token = (request.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  const anon = (env.VITE_SUPABASE_ANON_KEY ?? '').trim()
  if (!token || !anon) return json({ erro: 'Sem login' }, 401)
  const r = await fetch(`${baseSupabase(env)}/rest/v1/rpc/is_admin`, {
    method: 'POST',
    headers: { apikey: anon, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (!r.ok || (await r.json().catch(() => false)) !== true) return json({ erro: 'Sem permissão' }, 403)

  const url = new URL(request.url)
  const pasta = (url.searchParams.get('pasta') || 'peca').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 60) || 'peca'
  const ext = (url.searchParams.get('ext') || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '')
  const tipo = TIPOS[ext]
  if (!tipo) return json({ erro: 'Tipo de arquivo não aceito' }, 400)
  const tamanho = Number(request.headers.get('Content-Length') || 0)
  if (tamanho > LIMITE) return json({ erro: 'Arquivo grande demais (máx. 95 MB)' }, 413)

  const dados = await request.arrayBuffer()
  if (!dados.byteLength) return json({ erro: 'Arquivo vazio' }, 400)
  if (dados.byteLength > LIMITE) return json({ erro: 'Arquivo grande demais (máx. 95 MB)' }, 413)

  const chave = `produtos/${pasta}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`
  await env.MIDIA.put(chave, dados, { httpMetadata: { contentType: tipo, cacheControl: `public, max-age=${UM_ANO}, immutable` } })
  return json({ url: `/midia/${chave}`, caminho: chave })
}

/** O painel pergunta se o R2 já está ligado. */
export const onRequestGet = async ({ env }: Ctx): Promise<Response> => json({ r2: !!env.MIDIA })
