import { SUPABASE_KEY, SUPABASE_URL } from './supabase'

const cabecalho = { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` }

export type DadosCheckout = {
  itens: { varianteId: string; quantidade: number }[]
  cliente: { nome: string; email: string; telefone: string; cpf?: string }
  entrega: 'envio' | 'retirada'
  endereco?: { cep: string; rua: string; numero: string; complemento?: string; bairro: string; cidade: string; uf: string }
  observacao?: string
  origem: string
  /** pedido já aberto nesta página (pra não criar outro ao tentar de novo) */
  pedido?: string | null
  /** id do serviço de frete escolhido (PAC, SEDEX…) quando o frete é pelo CEP */
  frete_servico?: number | null
  /** código do cupom de desconto aplicado */
  cupom?: string | null
}

export type CupomAplicado = { codigo: string; tipo: 'percentual' | 'valor'; valor: number; desconto: number }
/** Confere o cupom no servidor e devolve quanto ele desconta deste subtotal. */
export async function validarCupom(codigo: string, subtotal: number): Promise<CupomAplicado> {
  const r = await fetch(`${SUPABASE_URL}/functions/v1/cupom`, {
    method: 'POST',
    headers: { ...cabecalho, 'Content-Type': 'application/json' },
    body: JSON.stringify({ codigo, subtotal }),
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok || j.erro) throw new Error(j.erro || 'Não foi possível conferir o cupom.')
  return j
}

export type OpcaoFrete = { id: number; nome: string; preco: number; prazo: number }
/** Opções de frete pelo CEP. Devolve null se o frete por CEP não estiver ligado. */
export async function cotarFrete(cep: string, itens: { varianteId: string; quantidade: number }[]): Promise<OpcaoFrete[] | null> {
  const r = await fetch(`${SUPABASE_URL}/functions/v1/frete`, {
    method: 'POST',
    headers: { ...cabecalho, 'Content-Type': 'application/json' },
    body: JSON.stringify({ cep, itens }),
  })
  if (r.status === 503) return null
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.erro || 'Não foi possível calcular o frete.')
  return j.opcoes
}

async function chamar(d: object) {
  const r = await fetch(`${SUPABASE_URL}/functions/v1/checkout`, {
    method: 'POST',
    headers: { ...cabecalho, 'Content-Type': 'application/json' },
    body: JSON.stringify(d),
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) {
    const e = new Error(j.erro || 'Não foi possível concluir. Tente de novo.') as Error & { pedido?: string }
    e.pedido = j.pedido
    throw e
  }
  return j
}

export type RespostaPix = { pedido: string; numero: number; pagamento: string; pix: { codigo: string; imagem: string; expira: string } }
export const gerarPix = (d: DadosCheckout): Promise<RespostaPix> => chamar({ ...d, modo: 'pix' })

export type RespostaCartao = { pedido: string; numero: number; pagamento: string; status: string; detalhe: string }
export const pagarCartao = (d: DadosCheckout, cartao: unknown): Promise<RespostaCartao> => chamar({ ...d, modo: 'cartao', cartao })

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
  desconto?: number | null
  cupom_codigo?: string | null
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
