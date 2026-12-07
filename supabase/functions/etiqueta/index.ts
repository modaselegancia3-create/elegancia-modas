// Etiquetas do Melhor Envio pelo painel: compra (com o saldo da conta), gera, imprime e pega o rastreio.
// Só funciona para quem está logado no painel como administradora.
import { createClient } from 'npm:@supabase/supabase-js@2'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (d: unknown, status = 200) =>
  new Response(JSON.stringify(d), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
const ME = 'https://melhorenvio.com.br/api/v2/me'
const so = (v: unknown) => String(v ?? '').replace(/\D/g, '')

async function me(caminho: string, metodo = 'GET', corpo?: unknown) {
  const r = await fetch(`${ME}${caminho}`, {
    method: metodo,
    headers: {
      Authorization: `Bearer ${Deno.env.get('MELHOR_ENVIO_TOKEN')}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'User-Agent': 'Elegancia Modas (eleganciafemininam@gmail.com)',
    },
    ...(corpo ? { body: JSON.stringify(corpo) } : {}),
  })
  const txt = await r.text()
  let dados: any = null
  try {
    dados = JSON.parse(txt)
  } catch {
    dados = txt
  }
  if (!r.ok) {
    console.error('ME', caminho, r.status, txt.slice(0, 1500))
    const msg =
      (typeof dados === 'object' && (dados?.message || dados?.error || (dados?.errors && JSON.stringify(dados.errors)))) || `Erro ${r.status}`
    throw new Error(String(msg))
  }
  return dados
}

/** Monta o remetente com os dados da conta do Melhor Envio (perfil, loja e endereço). */
async function remetente() {
  const [eu, lojas, ends] = await Promise.all([
    me(''),
    me('/companies').catch(() => null),
    me('/addresses').catch(() => null),
  ])
  const loja = (Array.isArray(lojas) ? lojas : lojas?.data)?.[0] ?? null
  const end = (Array.isArray(ends) ? ends : ends?.data)?.[0] ?? eu?.address ?? null
  const fone = so(eu?.phone?.phone ?? eu?.phone ?? loja?.phone?.phone ?? '')
  return {
    name: loja?.name || `${eu?.firstname ?? ''} ${eu?.lastname ?? ''}`.trim(),
    phone: fone,
    email: loja?.email || eu?.email,
    document: so(eu?.document),
    ...(loja?.document ? { company_document: so(loja.document) } : {}),
    ...(loja?.state_register ? { state_register: String(loja.state_register) } : {}),
    address: end?.address,
    complement: end?.complement ?? '',
    number: String(end?.number ?? 'S/N'),
    district: end?.district ?? 'Centro',
    city: end?.city?.city ?? end?.city,
    state_abbr: end?.city?.state?.state_abbr ?? end?.state_abbr,
    country_id: 'BR',
    postal_code: so(end?.postal_code),
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ erro: 'Método não permitido' }, 405)
  if (!Deno.env.get('MELHOR_ENVIO_TOKEN')) return json({ erro: 'Melhor Envio não configurado.' }, 503)

  // ---------- só administradora ----------
  const auth = req.headers.get('Authorization') ?? ''
  const url = Deno.env.get('SUPABASE_URL')!
  const usuario = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } })
  const { data: ok } = await usuario.rpc('is_admin')
  if (ok !== true) return json({ erro: 'Sem permissão.' }, 403)

  const sb = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  let b: any = {}
  try {
    b = await req.json()
  } catch {
    /* vazio */
  }

  try {
    if (b.acao === 'saldo') {
      const s = await me('/balance')
      return json({ saldo: Number(s?.balance ?? 0) })
    }
    if (b.acao === 'remetente') return json(await remetente())

    const id = String(b.pedido ?? '')
    if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ erro: 'Pedido inválido.' }, 400)
    const { data: p } = await sb
      .from('pedidos')
      .select('*, itens:pedido_itens(nome, cor, tamanho, quantidade, preco_unit, produto:produtos(peso_gramas))')
      .eq('id', id)
      .maybeSingle()
    if (!p) return json({ erro: 'Pedido não encontrado.' }, 404)
    if (p.entrega !== 'envio' || !p.endereco) return json({ erro: 'Esse pedido é para retirar na loja.' }, 400)

    // ---------- só imprimir de novo / atualizar rastreio ----------
    if (b.acao === 'imprimir' && p.me_id) {
      const imp = await me('/shipment/print', 'POST', { mode: 'private', orders: [p.me_id] })
      if (imp?.url) await sb.from('pedidos').update({ etiqueta_url: imp.url }).eq('id', id)
      return json({ url: imp?.url ?? p.etiqueta_url })
    }

    if (!['pago', 'separando', 'enviado'].includes(p.status)) return json({ erro: 'Só dá para gerar etiqueta de pedido pago.' }, 400)

    // ---------- nota fiscal (a loja sempre emite) ----------
    const chaveNova = so(b.nf_chave)
    if (chaveNova) {
      if (chaveNova.length !== 44) return json({ erro: 'A chave da nota fiscal tem 44 números. Confira e tente de novo.' }, 400)
      if (chaveNova !== p.nf_chave) {
        // mudou a nota antes de pagar a etiqueta: refaz o carrinho com a nota certa
        if (p.me_id && !p.etiqueta_url) {
          await me(`/cart/${p.me_id}`, 'DELETE').catch(() => null)
          p.me_id = null
          await sb.from('pedidos').update({ me_id: null }).eq('id', id)
        }
        p.nf_chave = chaveNova
        await sb.from('pedidos').update({ nf_chave: chaveNova }).eq('id', id)
      }
    }
    if (!p.me_id && so(p.nf_chave).length !== 44)
      return json({ erro: 'Coloque a chave da nota fiscal (44 números) antes de gerar a etiqueta.', precisaNota: true }, 400)

    let meId: string | null = p.me_id
    if (!meId) {
      // ---------- 1) coloca no carrinho do Melhor Envio ----------
      const { data: cfg } = await sb.from('configuracoes').select('pacote_altura, pacote_largura, pacote_comprimento').eq('id', 1).maybeSingle()
      const pecas = p.itens.reduce((t: number, i: any) => t + i.quantidade, 0)
      const peso = p.itens.reduce((t: number, i: any) => t + (Number(i.produto?.peso_gramas) || 400) * i.quantidade, 0)
      const e = p.endereco
      const servico =
        Number(p.frete_servico_id) || (/sedex/i.test(p.frete_servico ?? '') ? 2 : 1)
      const carrinho = await me('/cart', 'POST', {
        service: servico,
        from: await remetente(),
        to: {
          name: p.nome,
          phone: so(p.telefone),
          email: p.email,
          document: so(p.cpf),
          address: e.rua,
          complement: e.complemento ?? '',
          number: e.numero,
          district: e.bairro,
          city: e.cidade,
          state_abbr: e.uf,
          country_id: 'BR',
          postal_code: so(e.cep),
        },
        products: p.itens.map((i: any) => ({
          name: `${i.nome} ${i.cor} ${i.tamanho}`.slice(0, 60),
          quantity: i.quantidade,
          unitary_value: Number(i.preco_unit),
        })),
        volumes: [
          {
            height: Math.min(60, (Number(cfg?.pacote_altura) || 5) + Math.max(0, pecas - 1) * 3),
            width: Number(cfg?.pacote_largura) || 25,
            length: Number(cfg?.pacote_comprimento) || 30,
            weight: Math.max(0.1, Math.round(peso) / 1000),
          },
        ],
        options: {
          insurance_value: Number(p.subtotal),
          receipt: false,
          own_hand: false,
          reverse: false,
          non_commercial: false,
          invoice: { key: so(p.nf_chave) },
          platform: 'Elegância Modas',
          tags: [{ tag: `Pedido ${p.numero}`, url: null }],
        },
      })
      meId = String(carrinho?.id ?? '')
      if (!meId) throw new Error('O Melhor Envio não devolveu o número da etiqueta.')
      await sb.from('pedidos').update({ me_id: meId }).eq('id', id)
    }

    // ---------- 2) paga com o saldo, 3) gera, 4) imprime ----------
    const info = await me(`/orders/${meId}`).catch(() => null)
    const situacao = String(info?.status ?? '')
    if (!['released', 'posted', 'delivered', 'generated', 'paid'].includes(situacao)) {
      try {
        await me('/shipment/checkout', 'POST', { orders: [meId] })
      } catch (e) {
        const m = (e as Error).message
        if (/saldo|balance|insufficient|insuficiente/i.test(m))
          return json({ erro: 'Saldo insuficiente no Melhor Envio. Coloque saldo em Financeiro › Adicionar saldo (Pix) e tente de novo.', saldo: true }, 402)
        throw e
      }
    }
    if (!['released', 'posted', 'delivered'].includes(situacao)) {
      await me('/shipment/generate', 'POST', { orders: [meId] })
    }
    const imp = await me('/shipment/print', 'POST', { mode: 'private', orders: [meId] })
    let rastreio: string | null = p.codigo_rastreio
    try {
      const t = await me('/shipment/tracking', 'POST', { orders: [meId] })
      const r = t?.[meId]
      rastreio = r?.tracking || r?.melhorenvio_tracking || rastreio
    } catch {
      /* rastreio aparece depois */
    }
    await sb
      .from('pedidos')
      .update({
        etiqueta_url: imp?.url ?? null,
        codigo_rastreio: rastreio,
        status: p.status === 'pago' ? 'separando' : p.status,
      })
      .eq('id', id)
    return json({ url: imp?.url, rastreio })
  } catch (e) {
    return json({ erro: `Melhor Envio: ${(e as Error).message}` }, 502)
  }
})
