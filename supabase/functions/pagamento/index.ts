// Recebe os avisos do Mercado Pago (POST) e informa o status do pedido ao site (GET).
// O status sempre é buscado direto na API do Mercado Pago, então um aviso falso não muda nada.
import { createClient } from 'npm:@supabase/supabase-js@2'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
}
const json = (d: unknown, status = 200) =>
  new Response(JSON.stringify(d), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

const sb = () =>
  createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })

const FORMA: Record<string, string> = {
  pix: 'Pix',
  bank_transfer: 'Pix',
  credit_card: 'Cartão de crédito',
  debit_card: 'Cartão de débito',
  ticket: 'Boleto',
  account_money: 'Saldo Mercado Pago',
}

/** Busca o pagamento no Mercado Pago e atualiza o pedido. */
async function sincronizar(paymentId: string, pedidoEsperado?: string) {
  const token = Deno.env.get('MP_ACCESS_TOKEN')
  if (!token || !/^\d+$/.test(paymentId)) return
  const r = await fetch(`https://api.mercadopago.com/v1/payments/${paymentId}`, { headers: { Authorization: `Bearer ${token}` } })
  if (!r.ok) {
    console.error('MP pagamento', r.status, await r.text())
    return
  }
  const pg = await r.json()
  const pedidoId = String(pg.external_reference ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(pedidoId)) return
  if (pedidoEsperado && pedidoEsperado !== pedidoId) return

  const db = sb()
  const { data: ped } = await db.from('pedidos').select('id, status, total').eq('id', pedidoId).maybeSingle()
  if (!ped) return

  const forma = FORMA[pg.payment_type_id] ?? pg.payment_method_id ?? null
  const base: Record<string, unknown> = {
    mp_payment_id: String(pg.id),
    mp_status: pg.status,
    forma_pagamento: pg.installments > 1 ? `${forma} em ${pg.installments}x` : forma,
  }

  if (pg.status === 'approved') {
    if (Math.abs(Number(pg.transaction_amount) - Number(ped.total)) > 0.05) {
      console.error('Valor pago diferente do pedido', pedidoId, pg.transaction_amount, ped.total)
      await db.from('pedidos').update({ ...base, observacao: `ATENÇÃO: valor pago ${pg.transaction_amount} diferente do total` }).eq('id', pedidoId)
      return
    }
    const novo = ['aguardando_pagamento', 'cancelado'].includes(ped.status) ? 'pago' : ped.status
    await db.from('pedidos').update({ ...base, status: novo, pago_em: pg.date_approved ?? new Date().toISOString() }).eq('id', pedidoId)
    const { error } = await db.rpc('baixar_estoque_pedido', { p_pedido: pedidoId })
    if (error) console.error('baixa de estoque', error)
  } else if (['cancelled', 'refunded', 'charged_back'].includes(pg.status)) {
    await db.from('pedidos').update({ ...base, status: 'cancelado' }).eq('id', pedidoId)
  } else {
    // pending / in_process / rejected: continua aguardando (a cliente pode tentar de novo)
    if (ped.status === 'aguardando_pagamento') await db.from('pedidos').update(base).eq('id', pedidoId)
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  const url = new URL(req.url)

  // ---------- aviso do Mercado Pago ----------
  if (req.method === 'POST') {
    let corpo: any = {}
    try {
      corpo = await req.json()
    } catch {
      /* alguns avisos vêm só na URL */
    }
    const tipo = corpo?.type ?? corpo?.topic ?? url.searchParams.get('type') ?? url.searchParams.get('topic')
    const id = String(corpo?.data?.id ?? url.searchParams.get('data.id') ?? url.searchParams.get('id') ?? '')
    if (tipo === 'payment' && id) {
      try {
        await sincronizar(id)
      } catch (e) {
        console.error(e)
        return json({ ok: false }, 500) // o Mercado Pago tenta de novo
      }
    }
    return json({ ok: true })
  }

  // ---------- status para a página do pedido ----------
  if (req.method === 'GET') {
    const id = url.searchParams.get('pedido') ?? ''
    if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ erro: 'Pedido inválido' }, 400)
    const pagamento = url.searchParams.get('payment_id') ?? url.searchParams.get('collection_id')
    if (pagamento) {
      try {
        await sincronizar(pagamento, id)
      } catch (e) {
        console.error(e)
      }
    }
    const { data } = await sb()
      .from('pedidos')
      .select('numero, status, mp_status, total, subtotal, frete, desconto, cupom_codigo, entrega, forma_pagamento, nome, criado_em, itens:pedido_itens(nome, cor, tamanho, quantidade, preco_unit, foto_url)')
      .eq('id', id)
      .maybeSingle()
    if (!data) return json({ erro: 'Pedido não encontrado' }, 404)
    return json({ ...data, nome: String(data.nome).split(' ')[0] })
  }

  return json({ erro: 'Método não permitido' }, 405)
})
