import { createClient } from '@supabase/supabase-js'

// Aceita a URL mesmo se vier com /rest/v1/ ou barra no final
const urlBruta = ((import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? '').trim()
const url = urlBruta.replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '')
const key = ((import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? '').trim()

if (!url || !key) {
  console.error('Faltam VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY nas variáveis de ambiente')
}

export const SUPABASE_URL = url
export const SUPABASE_KEY = key

export const supabase = createClient(url || 'http://localhost', key || 'sem-chave')

/**
 * Fotos e vídeos do site passam pelo cache da Cloudflare (/midia/...) em vez de sair direto do Supabase.
 * No painel continua o endereço original (é o que fica salvo no banco).
 */
const PREFIXO_STORAGE = `${url}/storage/v1/object/public/`
export function viaCache<T>(dados: T): T {
  if (typeof window === 'undefined' || window.location.pathname.startsWith('/admin') || !url) return dados
  const txt = JSON.stringify(dados)
  if (!txt || !txt.includes(PREFIXO_STORAGE)) return dados
  return JSON.parse(txt.split(PREFIXO_STORAGE).join('/midia/')) as T
}
