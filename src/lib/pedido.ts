import { SUPABASE_KEY, SUPABASE_URL } from './supabase'

const cabecalho = { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` }

export type DadosCheckout = {
  itens: { varianteId: string; quantidade: number }[]
  cliente: { nome: string; email: string; telefone: string; cpf?: string }
  entrega: 'envio' | 'retirada'
  endereco?: { cep: string; rua: string; numero: string; complemento?: string; bairro: string; cidade: string; uf: string }
  observacao?: string
  origem: string
}

/** Cria o pedido no servidor e devolve o link de pagamento do Mercado Pago. */
export async function abrirPagamento(d: DadosCheckout): Promise<{ pedido: string; numero: number; url: string }> {
  const r = await fetch(`${SUPABASE_URL}/functions/v1/checkout`, {
    method: 'POST',
    headers: { ...cabecalho, 'Content-Type': 'application/json' },
    body: JSON.stringify(d),
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok || !j.url) throw new Error(j.erro || 'Não foi possível abrir o pagamento. Tente de novo.')
  return j
}

export type StatusPedido = {
  numero: number
  status: 'aguardando_pagamento' | 'pago' | 'separando' | 'enviado' | 'entregue' | 'cancelado'
  mp_status: string | null
  total: number
  subtotal: number
  frete: number
  entrega: 'envio' | 'retirada'
  forma_pagamento: string | null
  nome: string
  criado_em: string
  itens: { nome: string; cor: string; tamanho: string; quantidade: number; preco_unit: number; foto_url: string | null }[]
}

export async function buscarStatus(pedido: string, pagamento?: string | null): Promise<StatusPedido> {
  const q = new URLSearchParams({ pedido })
  if (pagamento) q.set('payment_id', pagamento)
  const r = await fetch(`${SUPABASE_URL}/functions/v1/pagamento?${q}`, { headers: cabecalho })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.erro || 'Pedido não encontrado')
  return j
}

export async function buscarCep(cep: string) {
  const c = cep.replace(/\D/g, '')
  if (c.length !== 8) return null
  try {
    const r = await fetch(`https://viacep.com.br/ws/${c}/json/`)
    const j = await r.json()
    if (j.erro) return null
    return { rua: j.logradouro ?? '', bairro: j.bairro ?? '', cidade: j.localidade ?? '', uf: j.uf ?? '' }
  } catch {
    return null
  }
}

export const STATUS_TEXTO: Record<StatusPedido['status'], string> = {
  aguardando_pagamento: 'Aguardando pagamento',
  pago: 'Pago',
  separando: 'Separando',
  enviado: 'Enviado',
  entregue: 'Entregue',
  cancelado: 'Cancelado',
}
