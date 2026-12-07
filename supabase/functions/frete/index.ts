// Calcula o frete pelo CEP usando o Melhor Envio (só os serviços escolhidos no painel).
import { createClient } from 'npm:@supabase/supabase-js@2'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (d: unknown, status = 200) =>
  new Response(JSON.stringify(d), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

export async function cotar(sb: any, cep: string, pedidos: { varianteId: string; quantidade: number }[]) {
  const token = Deno.env.get('MELHOR_ENVIO_TOKEN')
  if (!token) throw new Error('sem-token')
  const { data: cfg } = await sb
    .from('configuracoes')
    .select('cep_origem, frete_servicos, pacote_altura, pacote_largura, pacote_comprimento, frete_dias_extra')
    .eq('id', 1)
    .maybeSingle()
  const ids = [...new Set(pedidos.map((i) => String(i.varianteId)))].filter((id) => /^[0-9a-f-]{36}$/i.test(id))
  const { data: vars } = await sb
    .from('variantes')
    .select('id, produto:produtos(preco, preco_promocional, peso_gramas)')
    .in('id', ids)
  let peso = 0
  let valor = 0
  let pecas = 0
  for (const id of ids) {
    const q = pedidos.filter((i) => String(i.varianteId) === id).reduce((t, i) => t + Math.max(0, Math.floor(Number(i.quantidade) || 0)), 0)
    const p: any = vars?.find((v: any) => v.id === id)?.produto
    if (!p || q <= 0) continue
    pecas += q
    peso += (Number(p.peso_gramas) || 400) * q
    valor += Number(p.preco) * q
  }
  if (!pecas) throw new Error('vazio')
  const altura = Math.max(2, Number(cfg?.pacote_altura) || 5) + Math.max(0, pecas - 1) * 3
  const r = await fetch('https://melhorenvio.com.br/api/v2/me/shipment/calculate', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'User-Agent': 'Elegancia Modas (eleganciafemininam@gmail.com)',
    },
    body: JSON.stringify({
      from: { postal_code: String(cfg?.cep_origem || '75620000').replace(/\D/g, '') },
      to: { postal_code: cep },
      package: {
        height: Math.min(altura, 60),
        width: Number(cfg?.pacote_largura) || 25,
        length: Number(cfg?.pacote_comprimento) || 30,
        weight: Math.max(0.1, Math.round(peso) / 1000),
      },
      options: { insurance_value: Math.round(valor * 100) / 100, receipt: false, own_hand: false },
      services: String(cfg?.frete_servicos || '1,2'),
    }),
  })
  const lista = await r.json().catch(() => null)
  if (!r.ok || !Array.isArray(lista)) {
    console.error('Melhor Envio', r.status, JSON.stringify(lista))
    throw new Error('me')
  }
  const extra = Number(cfg?.frete_dias_extra) || 0
  return lista
    .filter((s: any) => !s.error && (s.custom_price || s.price))
    .map((s: any) => ({
      id: Number(s.id),
      nome: `${s.company?.name ?? ''} ${s.name ?? ''}`.trim(),
      preco: Math.round(Number(s.custom_price || s.price) * 100) / 100,
      prazo: Number(s.custom_delivery_time || s.delivery_time || 0) + extra,
    }))
    .sort((a: any, b: any) => a.preco - b.preco)
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ erro: 'Método não permitido' }, 405)
  let b: any
  try {
    b = await req.json()
  } catch {
    return json({ erro: 'Dados inválidos.' }, 400)
  }
  const cep = String(b?.cep ?? '').replace(/\D/g, '')
  if (cep.length !== 8) return json({ erro: 'CEP inválido.' }, 400)
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  try {
    const opcoes = await cotar(sb, cep, Array.isArray(b?.itens) ? b.itens.slice(0, 50) : [])
    if (!opcoes.length) return json({ erro: 'Não encontramos entrega para esse CEP.' }, 404)
    return json({ opcoes })
  } catch (e) {
    const m = (e as Error).message
    if (m === 'sem-token') return json({ erro: 'Frete por CEP ainda não configurado.' }, 503)
    if (m === 'vazio') return json({ erro: 'Sua sacola está vazia.' }, 400)
    return json({ erro: 'Não foi possível calcular o frete agora. Tente de novo.' }, 502)
  }
})
