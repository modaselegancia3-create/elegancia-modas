// Cria o pedido e a preferência de pagamento no Mercado Pago (Checkout Pro).
// Os preços e o estoque são conferidos aqui no servidor, nunca confiando no navegador.
import { createClient } from 'npm:@supabase/supabase-js@2'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (d: unknown, status = 200) =>
  new Response(JSON.stringify(d), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

const SITE_PADRAO = 'https://elegancia-modas.pages.dev'
function siteValido(o: unknown): string {
  const extra = (Deno.env.get('SITE_URL') ?? '').replace(/\/+$/, '')
  if (typeof o === 'string') {
    const s = o.replace(/\/+$/, '')
    if (/^https:\/\/([a-z0-9-]+\.)*elegancia-modas\.pages\.dev$/i.test(s) || /^https:\/\/(www\.)?eleganciamodass\.com\.br$/i.test(s) || (extra && s === extra)) return s
  }
  return extra || SITE_PADRAO
}

const hojeBR = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
function precoFinal(p: { preco: number; preco_promocional: number | null; promo_inicio: string | null; promo_fim: string | null }) {
  const promo = Number(p.preco_promocional)
  if (!promo || promo <= 0 || promo >= Number(p.preco)) return Number(p.preco)
  const h = hojeBR()
  if (p.promo_inicio && h < p.promo_inicio) return Number(p.preco)
  if (p.promo_fim && h > p.promo_fim) return Number(p.preco)
  return promo
}
const so = (v: unknown) => String(v ?? '').replace(/\D/g, '')
const txt = (v: unknown, max = 120) => String(v ?? '').trim().slice(0, max)
const r2 = (n: number) => Math.round(n * 100) / 100

// ---------- cupom de desconto ----------
const hojeBR2 = hojeBR
const reais = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

async function validarCupom(sb: any, codigo: string, subtotal: number) {
  const cod = String(codigo ?? '').trim().toUpperCase()
  if (!cod) throw new Error('Digite o cupom.')
  const { data: c } = await sb.from('cupons').select('*').eq('codigo', cod).maybeSingle()
  if (!c || !c.ativo) throw new Error('Cupom inválido.')
  if (c.validade && hojeBR2() > c.validade) throw new Error('Este cupom expirou.')
  if (c.limite_usos && c.usos >= c.limite_usos) throw new Error('Este cupom já esgotou.')
  if (c.minimo && subtotal < Number(c.minimo)) throw new Error(`Cupom válido para compras a partir de ${reais(Number(c.minimo))}.`)
  const bruto = c.tipo === 'percentual' ? (subtotal * Number(c.valor)) / 100 : Number(c.valor)
  const desconto = r2(Math.min(bruto, subtotal))
  return { codigo: cod, tipo: c.tipo, valor: Number(c.valor), desconto }
}


// ---------- frete pelo Melhor Envio (mesma conta usada no cálculo do site) ----------
async function cotar(sb: any, cep: string, pedidos: { varianteId: string; quantidade: number }[]) {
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

  const token = Deno.env.get('MP_ACCESS_TOKEN')
  if (!token) return json({ erro: 'Pagamento ainda não configurado na loja.' }, 503)

  let b: any
  try {
    b = await req.json()
  } catch {
    return json({ erro: 'Dados inválidos.' }, 400)
  }

  // ---------- dados da cliente ----------
  const nome = txt(b?.cliente?.nome)
  const email = txt(b?.cliente?.email).toLowerCase()
  const telefone = so(b?.cliente?.telefone).slice(0, 13)
  const cpf = so(b?.cliente?.cpf)
  if (nome.split(' ').filter(Boolean).length < 2) return json({ erro: 'Informe nome e sobrenome.' }, 400)
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ erro: 'E-mail inválido.' }, 400)
  if (telefone.length < 10) return json({ erro: 'WhatsApp inválido.' }, 400)
  if (cpf && cpf.length !== 11) return json({ erro: 'CPF inválido.' }, 400)

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  })
  const { data: cfg } = await sb
    .from('configuracoes')
    .select('nome_loja, frete_fixo, frete_gratis_acima, retirada_ativa, parcelas_sem_juros, frete_modo')
    .eq('id', 1)
    .maybeSingle()

  const entrega = b?.entrega === 'retirada' && cfg?.retirada_ativa ? 'retirada' : 'envio'
  let endereco: Record<string, string> | null = null
  if (entrega === 'envio') {
    const e = b?.endereco ?? {}
    endereco = {
      cep: so(e.cep).slice(0, 8),
      rua: txt(e.rua),
      numero: txt(e.numero, 20),
      complemento: txt(e.complemento, 80),
      bairro: txt(e.bairro, 80),
      cidade: txt(e.cidade, 80),
      uf: txt(e.uf, 2).toUpperCase(),
    }
    if (cpf.length !== 11) return json({ erro: 'Informe o CPF (é obrigatório para a etiqueta dos Correios).' }, 400)
    if (endereco.cep.length !== 8 || !endereco.rua || !endereco.numero || !endereco.bairro || !endereco.cidade || endereco.uf.length !== 2) {
      return json({ erro: 'Confira o endereço de entrega.' }, 400)
    }
  }

  // ---------- itens (preço e estoque conferidos aqui) ----------
  const pedidos: { varianteId: string; quantidade: number }[] = Array.isArray(b?.itens) ? b.itens.slice(0, 50) : []
  const ids = [...new Set(pedidos.map((i) => String(i.varianteId)))].filter((id) => /^[0-9a-f-]{36}$/i.test(id))
  if (!ids.length) return json({ erro: 'Sua sacola está vazia.' }, 400)

  const { data: vars, error: eVar } = await sb
    .from('variantes')
    .select('id, cor, tamanho, estoque, produto:produtos(id, nome, slug, ativo, preco, preco_promocional, promo_inicio, promo_fim, fotos:produto_fotos(url, ordem))')
    .in('id', ids)
  if (eVar) {
    console.error(eVar)
    return json({ erro: 'Não foi possível conferir as peças.' }, 500)
  }

  const itens: any[] = []
  for (const id of ids) {
    const q = pedidos.filter((i) => String(i.varianteId) === id).reduce((t, i) => t + Math.max(0, Math.floor(Number(i.quantidade) || 0)), 0)
    if (q <= 0) continue
    const v: any = vars?.find((x: any) => x.id === id)
    const p = v?.produto
    if (!v || !p || !p.ativo) return json({ erro: 'Uma das peças não está mais disponível. Confira sua sacola.' }, 409)
    if (v.estoque < q) {
      return json({ erro: `${p.nome} (${v.cor}, ${v.tamanho}): só ${v.estoque} em estoque. Ajuste a sacola.` }, 409)
    }
    const foto = [...(p.fotos ?? [])].sort((a: any, b: any) => a.ordem - b.ordem)[0]?.url ?? null
    itens.push({ produto_id: p.id, variante_id: v.id, nome: p.nome, cor: v.cor, tamanho: v.tamanho, foto_url: foto, preco_unit: r2(precoFinal(p)), quantidade: q })
  }
  if (!itens.length) return json({ erro: 'Sua sacola está vazia.' }, 400)

  const subtotal = r2(itens.reduce((t, i) => t + i.preco_unit * i.quantidade, 0))
  const gratis = cfg?.frete_gratis_acima && subtotal >= Number(cfg.frete_gratis_acima)
  let frete = entrega === 'envio' && !gratis ? r2(Number(cfg?.frete_fixo) || 0) : 0
  let freteServico = entrega === 'retirada' ? 'Retirada na loja' : frete ? 'Envio' : 'Frete grátis'
  let freteServicoId: number | null = entrega === 'envio' ? Number(b?.frete_servico) || 1 : null
  if (entrega === 'envio' && !gratis && cfg?.frete_modo === 'melhorenvio' && Deno.env.get('MELHOR_ENVIO_TOKEN')) {
    let ops: any[] = []
    try {
      ops = await cotar(sb, endereco!.cep, pedidos)
    } catch (e) {
      console.error('frete', e)
      return json({ erro: 'Não foi possível calcular o frete agora. Tente de novo.' }, 502)
    }
    const op = ops.find((o) => o.id === Number(b?.frete_servico))
    if (!op) return json({ erro: 'Escolha a forma de envio (PAC ou SEDEX).' }, 400)
    frete = r2(op.preco)
    freteServico = `${op.nome} (${op.prazo} dias úteis)`
    freteServicoId = op.id
  }
  // ---------- cupom ----------
  let desconto = 0
  let cupomCodigo: string | null = null
  if (b?.cupom) {
    try {
      const c = await validarCupom(sb, b.cupom, subtotal)
      desconto = c.desconto
      cupomCodigo = c.codigo
    } catch (e) {
      return json({ erro: (e as Error).message, cupom: true }, 400)
    }
  }
  const total = r2(subtotal - desconto + frete)
  if (total < 1) return json({ erro: 'O valor mínimo do pedido é R$ 1,00.' }, 400)

  // ---------- grava o pedido (ou reaproveita o que esta página já abriu) ----------
  let ped: { id: string; numero: number } | null = null
  const anterior = typeof b?.pedido === 'string' && /^[0-9a-f-]{36}$/i.test(b.pedido) ? b.pedido : null
  if (anterior) {
    const { data: ant } = await sb.from('pedidos').select('id, numero, status, total, email').eq('id', anterior).maybeSingle()
    if (ant && ant.status === 'aguardando_pagamento' && Math.abs(Number(ant.total) - total) < 0.01 && ant.email === email) {
      ped = { id: ant.id, numero: ant.numero }
    }
  }
  if (!ped) {
    const { data: novo, error: ePed } = await sb
      .from('pedidos')
      .insert({
        nome,
        email,
        telefone,
        cpf: cpf || null,
        endereco,
        entrega,
        subtotal,
        frete,
        desconto,
        cupom_codigo: cupomCodigo,
        total,
        frete_servico: freteServico,
        frete_servico_id: freteServicoId,
        observacao: txt(b?.observacao, 500) || null,
      })
      .select('id, numero')
      .single()
    if (ePed || !novo) {
      console.error(ePed)
      return json({ erro: 'Não foi possível criar o pedido.' }, 500)
    }
    const { error: eItens } = await sb.from('pedido_itens').insert(itens.map((i) => ({ ...i, pedido_id: novo.id })))
    if (eItens) {
      console.error(eItens)
      await sb.from('pedidos').delete().eq('id', novo.id)
      return json({ erro: 'Não foi possível criar o pedido.' }, 500)
    }
    ped = novo
  }

  const base = Deno.env.get('SUPABASE_URL')!.replace(/\/+$/, '')
  const partes = nome.split(' ').filter(Boolean)
  const descricao = itens.length === 1 ? `${itens[0].nome} (${itens[0].tamanho})` : `${itens.length} peças`
  const pagador = {
    email,
    first_name: partes[0],
    last_name: partes.slice(1).join(' '),
    ...(cpf ? { identification: { type: 'CPF', number: cpf } } : {}),
  }

  // ---------- Pix direto no site ----------
  if (b?.modo === 'pix') {
    const expira = new Date(Date.now() + 30 * 60 * 1000).toISOString().replace('Z', '-00:00')
    const r = await fetch('https://api.mercadopago.com/v1/payments', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'X-Idempotency-Key': crypto.randomUUID() },
      body: JSON.stringify({
        transaction_amount: total,
        description: `Elegância · ${descricao}`.slice(0, 250),
        payment_method_id: 'pix',
        payer: pagador,
        external_reference: ped.id,
        notification_url: `${base}/functions/v1/pagamento`,
        date_of_expiration: expira,
      }),
    })
    const pg = await r.json().catch(() => ({}))
    const td = pg?.point_of_interaction?.transaction_data
    if (!r.ok || !td?.qr_code) {
      console.error('MP pix', r.status, JSON.stringify(pg))
      return json({ erro: 'Não foi possível gerar o Pix. Tente de novo.' }, 502)
    }
    await sb.from('pedidos').update({ mp_payment_id: String(pg.id), mp_status: pg.status, forma_pagamento: 'Pix' }).eq('id', ped.id)
    return json({ pedido: ped.id, numero: ped.numero, pagamento: String(pg.id), pix: { codigo: td.qr_code, imagem: td.qr_code_base64, expira } })
  }

  // ---------- cartão direto no site (dados do cartão vêm protegidos pelo Mercado Pago) ----------
  if (b?.modo === 'cartao') {
    const c = b?.cartao ?? {}
    if (!c.token || !c.payment_method_id) return json({ erro: 'Confira os dados do cartão.' }, 400)
    const ident = c?.payer?.identification?.number ? { type: c.payer.identification.type || 'CPF', number: so(c.payer.identification.number) } : pagador.identification
    const r = await fetch('https://api.mercadopago.com/v1/payments', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'X-Idempotency-Key': crypto.randomUUID() },
      body: JSON.stringify({
        transaction_amount: total,
        token: String(c.token),
        description: `Elegância · ${descricao}`.slice(0, 250),
        installments: Math.min(18, Math.max(1, Math.floor(Number(c.installments) || 1))),
        payment_method_id: String(c.payment_method_id),
        ...(c.issuer_id ? { issuer_id: String(c.issuer_id) } : {}),
        payer: { ...pagador, email: txt(c?.payer?.email) || email, ...(ident ? { identification: ident } : {}) },
        external_reference: ped.id,
        notification_url: `${base}/functions/v1/pagamento`,
        statement_descriptor: 'ELEGANCIA',
      }),
    })
    const pg = await r.json().catch(() => ({}))
    if (!r.ok || !pg?.id) {
      console.error('MP cartão', r.status, JSON.stringify(pg))
      return json({ erro: 'O pagamento não foi aceito. Confira os dados do cartão ou tente outro.', pedido: ped.id }, 402)
    }
    return json({ pedido: ped.id, numero: ped.numero, pagamento: String(pg.id), status: pg.status, detalhe: pg.status_detail })
  }

  // ---------- preferência no Mercado Pago ----------
  const site = siteValido(b?.origem)
  const pref = {
    items: desconto > 0 ? [
      {
        id: ped.id,
        title: `Pedido ${ped.numero} · Elegância${cupomCodigo ? ` (cupom ${cupomCodigo})` : ''}`,
        quantity: 1,
        unit_price: total,
        currency_id: 'BRL',
      },
    ] : [
      ...itens.map((i) => ({
        id: i.variante_id,
        title: `${i.nome} · ${i.cor} · ${i.tamanho}`.slice(0, 250),
        quantity: i.quantidade,
        unit_price: i.preco_unit,
        currency_id: 'BRL',
        ...(i.foto_url ? { picture_url: i.foto_url.startsWith('/') ? `${site}${i.foto_url}` : i.foto_url } : {}),
      })),
      ...(frete > 0 ? [{ id: 'frete', title: 'Frete', quantity: 1, unit_price: frete, currency_id: 'BRL' }] : []),
    ],
    payer: {
      name: partes[0],
      surname: partes.slice(1).join(' '),
      email,
      phone: { area_code: telefone.slice(-11, -9), number: telefone.slice(-9) },
      ...(cpf ? { identification: { type: 'CPF', number: cpf } } : {}),
    },
    external_reference: ped.id,
    notification_url: `${base}/functions/v1/pagamento`,
    back_urls: {
      success: `${site}/pedido/${ped.id}`,
      pending: `${site}/pedido/${ped.id}`,
      failure: `${site}/pedido/${ped.id}`,
    },
    auto_return: 'approved',
    statement_descriptor: 'ELEGANCIA',
    payment_methods: { installments: 18 },
    metadata: { pedido_numero: ped.numero },
  }

  const resp = await fetch('https://api.mercadopago.com/checkout/preferences', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'X-Idempotency-Key': crypto.randomUUID() },
    body: JSON.stringify(pref),
  })
  const mp = await resp.json().catch(() => ({}))
  if (!resp.ok || !mp.init_point) {
    console.error('MP preferência', resp.status, JSON.stringify(mp))
    await sb.from('pedidos').update({ status: 'cancelado', observacao: 'Falha ao abrir pagamento' }).eq('id', ped.id)
    return json({ erro: 'O Mercado Pago não respondeu. Tente de novo em instantes.' }, 502)
  }
  await sb.from('pedidos').update({ mp_preference_id: mp.id }).eq('id', ped.id)

  return json({ pedido: ped.id, numero: ped.numero, url: mp.init_point })
})
