// Confere um cupom de desconto para mostrar no checkout (o valor final é sempre recalculado no checkout).
import { createClient } from 'npm:@supabase/supabase-js@2'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (d: unknown, status = 200) =>
  new Response(JSON.stringify(d), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
const hojeBR = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
const r2 = (n: number) => Math.round(n * 100) / 100
const reais = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

export async function validarCupom(sb: any, codigo: string, subtotal: number) {
  const cod = String(codigo ?? '').trim().toUpperCase()
  if (!cod) throw new Error('Digite o cupom.')
  const { data: c } = await sb.from('cupons').select('*').eq('codigo', cod).maybeSingle()
  if (!c || !c.ativo) throw new Error('Cupom inválido.')
  if (c.validade && hojeBR() > c.validade) throw new Error('Este cupom expirou.')
  if (c.limite_usos && c.usos >= c.limite_usos) throw new Error('Este cupom já esgotou.')
  if (c.minimo && subtotal < Number(c.minimo)) throw new Error(`Cupom válido para compras a partir de ${reais(Number(c.minimo))}.`)
  const bruto = c.tipo === 'percentual' ? (subtotal * Number(c.valor)) / 100 : Number(c.valor)
  const desconto = r2(Math.min(bruto, subtotal))
  return { codigo: cod, tipo: c.tipo, valor: Number(c.valor), desconto }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ erro: 'Método não permitido' }, 405)
  let b: any = {}
  try {
    b = await req.json()
  } catch {
    /* vazio */
  }
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  try {
    return json(await validarCupom(sb, b?.codigo, Math.max(0, Number(b?.subtotal) || 0)))
  } catch (e) {
    return json({ erro: (e as Error).message }, 400)
  }
})
