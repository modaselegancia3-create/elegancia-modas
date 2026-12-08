import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { dinheiro } from '../../lib/format'
import { STATUS_TEXTO } from '../../lib/pedido'
import { linkWhats } from '../../lib/whatsapp'

type Status = keyof typeof STATUS_TEXTO
type Pedido = {
  id: string
  numero: number
  nome: string
  email: string
  telefone: string | null
  cpf: string | null
  endereco: Record<string, string> | null
  entrega: 'envio' | 'retirada'
  subtotal: number
  frete: number
  desconto: number | null
  cupom_codigo: string | null
  total: number
  forma_pagamento: string | null
  status: Status
  mp_status: string | null
  mp_payment_id: string | null
  codigo_rastreio: string | null
  frete_servico: string | null
  me_id: string | null
  etiqueta_url: string | null
  nf_chave: string | null
  observacao: string | null
  criado_em: string
  itens: { nome: string; cor: string; tamanho: string; quantidade: number; preco_unit: number; foto_url: string | null }[]
}

const FILTROS: { id: string; t: string; status: Status[] | null }[] = [
  { id: 'separar', t: 'Para separar', status: ['pago', 'separando'] },
  { id: 'enviados', t: 'Enviados', status: ['enviado', 'entregue'] },
  { id: 'aguardando', t: 'Aguardando', status: ['aguardando_pagamento'] },
  { id: 'todos', t: 'Todos', status: null },
]
const COR: Record<Status, string> = {
  aguardando_pagamento: 'bg-[#F3EFE6] text-[#6F675C]',
  pago: 'bg-[#E4EFE5] text-[#25502A]',
  separando: 'bg-[#FFF3D6] text-[#7A5A00]',
  enviado: 'bg-[#E3ECF6] text-[#1F4A7A]',
  entregue: 'bg-[#E9E6F3] text-[#463C7A]',
  cancelado: 'bg-[#F6E3DE] text-[#A3361F]',
}
const data = (s: string) =>
  new Date(s).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

export default function Pedidos() {
  const [filtro, setFiltro] = useState('separar')
  const [lista, setLista] = useState<Pedido[] | null>(null)
  const [aberto, setAberto] = useState<string | null>(null)
  const [erro, setErro] = useState('')

  async function carregar() {
    setErro('')
    const { data: d, error } = await supabase
      .from('pedidos')
      .select('*, itens:pedido_itens(nome, cor, tamanho, quantidade, preco_unit, foto_url)')
      .order('criado_em', { ascending: false })
      .limit(200)
    if (error) {
      console.error(error)
      setErro('Não foi possível carregar os pedidos.')
      setLista([])
      return
    }
    setLista(d as Pedido[])
  }
  useEffect(() => {
    carregar()
  }, [])

  async function atualizar(id: string, parte: Partial<Pedido>) {
    setLista((l) => l?.map((p) => (p.id === id ? { ...p, ...parte } : p)) ?? null)
    const { error } = await supabase.from('pedidos').update(parte).eq('id', id)
    if (error) {
      console.error(error)
      alert('Não foi possível salvar. Tente de novo.')
      carregar()
    }
  }

  const [gerando, setGerando] = useState<string | null>(null)
  const [saldo, setSaldo] = useState<number | null>(null)
  useEffect(() => {
    supabase.functions
      .invoke('etiqueta', { body: { acao: 'saldo' } })
      .then(({ data }) => typeof data?.saldo === 'number' && setSaldo(data.saldo))
      .catch(() => undefined)
  }, [])

  const [notas, setNotas] = useState<Record<string, string>>({})
  async function etiqueta(p: Pedido) {
    const chave = (notas[p.id] ?? p.nf_chave ?? '').replace(/\D/g, '')
    if (!p.etiqueta_url && chave.length !== 44) {
      alert('Coloque a chave da nota fiscal (44 números) antes de gerar a etiqueta.')
      return
    }
    // abre a aba já no clique (o celular bloqueia abrir depois)
    const aba = window.open('', '_blank')
    aba?.document.write('<p style="font-family:sans-serif;padding:24px">Gerando etiqueta…</p>')
    setGerando(p.id)
    try {
      // 'gerar' cuida de tudo: se já foi paga, só imprime de novo
      const { data, error } = await supabase.functions.invoke('etiqueta', { body: { pedido: p.id, acao: 'gerar', nf_chave: chave || undefined } })
      const resp = data
      if (error) {
        const corpo = await (error as { context?: Response }).context?.json?.().catch(() => null)
        throw new Error(corpo?.erro || 'Não foi possível gerar a etiqueta.')
      }
      if (!resp?.url) throw new Error(resp?.erro || 'O Melhor Envio não devolveu a etiqueta.')
      if (aba) aba.location.href = resp.url
      else window.location.href = resp.url
      await carregar()
      const s = await supabase.functions.invoke('etiqueta', { body: { acao: 'saldo' } })
      if (typeof s.data?.saldo === 'number') setSaldo(s.data.saldo)
    } catch (e) {
      aba?.close()
      alert(e instanceof Error ? e.message : 'Não foi possível gerar a etiqueta.')
      carregar()
    } finally {
      setGerando(null)
    }
  }

  const f = FILTROS.find((x) => x.id === filtro)!
  const visiveis = (lista ?? []).filter((p) => !f.status || f.status.includes(p.status))

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-serif text-3xl">Vendas</h1>
        <div className="flex gap-2">
          <Link to="/admin/cupons" className="min-h-[44px] px-4 inline-flex items-center bg-ink text-white text-xs uppercase tracking-[0.12em]">
            Cupons
          </Link>
          <button type="button" onClick={carregar} className="min-h-[44px] px-4 border border-ink text-xs uppercase tracking-[0.12em]">
          Atualizar
        </button>
        </div>
      </div>

      {lista && <Resumo lista={lista} />}

      {saldo !== null && (
        <a
          href="https://melhorenvio.com.br/painel"
          target="_blank"
          rel="noreferrer"
          className="bg-white border border-line p-4 flex items-center justify-between gap-3"
        >
          <span className="flex flex-col">
            <span className="text-[10px] tracking-[0.12em] uppercase text-muted">Saldo para etiquetas (Melhor Envio)</span>
            <strong className={`font-medium ${saldo < 30 ? 'text-[#A3361F]' : ''}`}>{dinheiro(saldo)}</strong>
          </span>
          <span className="text-xs underline shrink-0">Adicionar saldo</span>
        </a>
      )}

      <h2 className="font-serif text-2xl mt-2">Pedidos</h2>
      <div className="flex gap-2 overflow-x-auto sem-barra -mx-4 px-4">
        {FILTROS.map((x) => (
          <button
            key={x.id}
            type="button"
            onClick={() => setFiltro(x.id)}
            aria-pressed={filtro === x.id}
            className={`shrink-0 min-h-[40px] px-4 rounded-full border text-sm ${filtro === x.id ? 'bg-ink text-white border-ink' : 'bg-white border-[#CFCAC2]'}`}
          >
            {x.t}
          </button>
        ))}
      </div>

      {erro && <p className="text-sm text-[#A3361F]">{erro}</p>}
      {!lista && <p className="text-sm text-muted">Carregando…</p>}
      {lista && visiveis.length === 0 && <p className="text-sm text-muted py-8 text-center">Nenhum pedido aqui.</p>}

      <ul className="flex flex-col gap-3">
        {visiveis.map((p) => {
          const abertoAqui = aberto === p.id
          const e = p.endereco
          return (
            <li key={p.id} className="bg-white border border-line min-w-0">
              <button type="button" onClick={() => setAberto(abertoAqui ? null : p.id)} className="w-full text-left p-4 flex gap-3 items-start">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <strong className="font-medium">#{p.numero}</strong>
                    <span className={`text-[11px] px-2 py-0.5 rounded-full ${COR[p.status]}`}>{STATUS_TEXTO[p.status]}</span>
                    {p.entrega === 'retirada' && <span className="text-[11px] px-2 py-0.5 rounded-full bg-cream">Retirada</span>}
                  </div>
                  <span className="block text-sm truncate mt-1">{p.nome}</span>
                  <span className="block text-xs text-muted">
                    {data(p.criado_em)} · {p.itens.reduce((t, i) => t + i.quantidade, 0)} {p.itens.length === 1 && p.itens[0].quantidade === 1 ? 'peça' : 'peças'}
                  </span>
                </div>
                <span className="text-sm font-medium shrink-0">{dinheiro(Number(p.total))}</span>
              </button>

              {abertoAqui && (
                <div className="border-t border-line p-4 flex flex-col gap-4">
                  <ul className="flex flex-col gap-2">
                    {p.itens.map((i, k) => (
                      <li key={k} className="flex gap-3 items-center">
                        {i.foto_url && <img src={i.foto_url} alt="" className="w-12 h-16 object-cover shrink-0" />}
                        <div className="flex-1 min-w-0 text-sm">
                          <span className="block truncate">{i.nome}</span>
                          <span className="text-xs text-muted">
                            {i.cor} · Tam. {i.tamanho} · {i.quantidade}x
                          </span>
                        </div>
                        <span className="text-sm">{dinheiro(i.preco_unit * i.quantidade)}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="text-sm flex flex-col gap-1 border-t border-line pt-3">
                    {Number(p.desconto) > 0 && (
                      <span className="text-[#2F6B3A]">
                        Cupom {p.cupom_codigo}: −{dinheiro(Number(p.desconto))}
                      </span>
                    )}
                    <span>Frete: {Number(p.frete) ? dinheiro(Number(p.frete)) : p.entrega === 'retirada' ? 'retirada na loja' : 'grátis'}</span>
                    {p.forma_pagamento && <span>Pagamento: {p.forma_pagamento}</span>}
                    {p.mp_payment_id && <span className="text-xs text-muted">Mercado Pago nº {p.mp_payment_id}</span>}
                  </div>
                  <div className="text-sm flex flex-col gap-1 border-t border-line pt-3">
                    <strong className="font-medium">{p.nome}</strong>
                    {p.telefone && <span>{p.telefone}</span>}
                    <span className="break-all">{p.email}</span>
                    {p.cpf && <span>CPF {p.cpf}</span>}
                    {e && (
                      <span className="text-muted mt-1">
                        {e.rua}, {e.numero}
                        {e.complemento ? ` · ${e.complemento}` : ''} · {e.bairro} · {e.cidade}-{e.uf} · CEP {e.cep}
                      </span>
                    )}
                    {p.observacao && <span className="mt-1 bg-cream px-3 py-2">Obs.: {p.observacao}</span>}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-line pt-3">
                    <label className="flex flex-col gap-1.5 text-xs tracking-[0.1em] uppercase text-muted">
                      Situação
                      <select
                        className="border border-[#CFCAC2] bg-white px-3 py-3 text-base text-ink normal-case tracking-normal"
                        value={p.status}
                        onChange={(ev) => atualizar(p.id, { status: ev.target.value as Status })}
                      >
                        {(Object.keys(STATUS_TEXTO) as Status[]).map((s) => (
                          <option key={s} value={s}>
                            {STATUS_TEXTO[s]}
                          </option>
                        ))}
                      </select>
                    </label>
                    {p.entrega === 'envio' && (
                      <label className="flex flex-col gap-1.5 text-xs tracking-[0.1em] uppercase text-muted">
                        Código de rastreio
                        <input
                          className="border border-[#CFCAC2] bg-white px-3 py-3 text-base text-ink normal-case tracking-normal"
                          defaultValue={p.codigo_rastreio ?? ''}
                          onBlur={(ev) => ev.target.value !== (p.codigo_rastreio ?? '') && atualizar(p.id, { codigo_rastreio: ev.target.value.trim() || null })}
                          placeholder="Opcional"
                        />
                      </label>
                    )}
                  </div>

                  {p.entrega === 'envio' && ['pago', 'separando', 'enviado'].includes(p.status) && (
                    <div className="flex flex-col gap-1.5">
                      {!p.etiqueta_url && (
                        <label className="flex flex-col gap-1.5 text-xs tracking-[0.1em] uppercase text-muted">
                          Chave da nota fiscal (44 números)
                          <input
                            className="border border-[#CFCAC2] bg-white px-3 py-3 text-sm text-ink normal-case tracking-normal font-mono"
                            inputMode="numeric"
                            value={notas[p.id] ?? p.nf_chave ?? ''}
                            onChange={(ev) => setNotas((n) => ({ ...n, [p.id]: ev.target.value.replace(/\D/g, '').slice(0, 44) }))}
                            placeholder="Cole aqui a chave de acesso da NF-e"
                          />
                          <span className="normal-case tracking-normal text-[11px]">
                            {((notas[p.id] ?? p.nf_chave ?? '').length || 0)}/44 · está no DANFE, embaixo do código de barras
                          </span>
                        </label>
                      )}
                      <button
                        type="button"
                        onClick={() => etiqueta(p)}
                        disabled={gerando === p.id}
                        className="min-h-[52px] bg-ink text-white text-xs tracking-[0.14em] uppercase inline-flex items-center justify-center gap-2 disabled:bg-[#8F887E]"
                      >
                        {gerando === p.id ? 'Gerando etiqueta…' : p.etiqueta_url ? '🖨 Imprimir etiqueta de novo' : '🏷 Gerar e imprimir etiqueta'}
                      </button>
                      <span className="text-[11px] text-muted">
                        {p.frete_servico ?? 'Correios'}
                        {p.etiqueta_url ? ' · etiqueta já paga' : ' · o valor sai do saldo do Melhor Envio'}
                      </span>
                    </div>
                  )}

                  {p.telefone && (
                    <a
                      href={linkWhats(
                        p.status === 'enviado' && p.codigo_rastreio
                          ? `Olá, ${p.nome.split(' ')[0]}! Seu pedido nº ${p.numero} foi enviado. Código de rastreio: ${p.codigo_rastreio}`
                          : `Olá, ${p.nome.split(' ')[0]}! Aqui é da Elegância, sobre o seu pedido nº ${p.numero}.`,
                        p.telefone,
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="min-h-[48px] bg-[#1F7A4D] text-white text-xs tracking-[0.14em] uppercase inline-flex items-center justify-center"
                    >
                      Chamar no WhatsApp
                    </a>
                  )}
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/* ---------------- resumo de vendas ---------------- */
const PAGOS: Status[] = ['pago', 'separando', 'enviado', 'entregue']
const PERIODOS = [
  { id: 'hoje', t: 'Hoje' },
  { id: '7', t: '7 dias' },
  { id: 'mes', t: 'Este mês' },
  { id: 'mes-passado', t: 'Mês passado' },
] as const
type Periodo = (typeof PERIODOS)[number]['id']

function intervalo(p: Periodo): [Date, Date] {
  const agora = new Date()
  const ini = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate())
  if (p === 'hoje') return [ini, agora]
  if (p === '7') return [new Date(ini.getTime() - 6 * 864e5), agora]
  if (p === 'mes') return [new Date(agora.getFullYear(), agora.getMonth(), 1), agora]
  return [new Date(agora.getFullYear(), agora.getMonth() - 1, 1), new Date(agora.getFullYear(), agora.getMonth(), 1)]
}

function Resumo({ lista }: { lista: Pedido[] }) {
  const [periodo, setPeriodo] = useState<Periodo>('mes')
  const [ini, fim] = intervalo(periodo)
  const vendas = lista.filter((p) => {
    if (!PAGOS.includes(p.status)) return false
    const d = new Date((p as Pedido & { pago_em?: string }).pago_em || p.criado_em)
    return d >= ini && d < new Date(fim.getTime() + 1)
  })
  const total = vendas.reduce((t, p) => t + Number(p.total), 0)
  const pecas = vendas.reduce((t, p) => t + p.itens.reduce((x, i) => x + i.quantidade, 0), 0)
  const ticket = vendas.length ? total / vendas.length : 0
  const aguardando = lista.filter((p) => p.status === 'aguardando_pagamento')
  const paraSeparar = lista.filter((p) => p.status === 'pago').length

  const porForma = new Map<string, number>()
  for (const p of vendas) {
    const f = (p.forma_pagamento ?? 'Outro').replace(/ em \d+x$/, '')
    porForma.set(f, (porForma.get(f) ?? 0) + Number(p.total))
  }
  const ranking = new Map<string, { q: number; v: number; foto: string | null }>()
  for (const p of vendas)
    for (const i of p.itens) {
      const r = ranking.get(i.nome) ?? { q: 0, v: 0, foto: i.foto_url }
      r.q += i.quantidade
      r.v += i.quantidade * Number(i.preco_unit)
      ranking.set(i.nome, r)
    }
  const top = [...ranking.entries()].sort((a, b) => b[1].q - a[1].q).slice(0, 5)

  return (
    <section className="flex flex-col gap-4">
      <div className="flex gap-2 overflow-x-auto sem-barra -mx-4 px-4">
        {PERIODOS.map((x) => (
          <button
            key={x.id}
            type="button"
            onClick={() => setPeriodo(x.id)}
            aria-pressed={periodo === x.id}
            className={`shrink-0 min-h-[40px] px-4 rounded-full border text-sm ${periodo === x.id ? 'bg-ink text-white border-ink' : 'bg-white border-[#CFCAC2]'}`}
          >
            {x.t}
          </button>
        ))}
      </div>

      <div className="bg-ink text-white p-5 flex flex-col gap-1">
        <span className="text-xs tracking-[0.16em] uppercase text-[#D4B377]">Total vendido</span>
        <strong className="font-serif text-4xl font-normal">{dinheiro(total)}</strong>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {[
          ['Vendas', String(vendas.length)],
          ['Peças', String(pecas)],
          ['Ticket médio', dinheiro(ticket)],
        ].map(([t, v]) => (
          <div key={t} className="bg-white border border-line p-3 flex flex-col gap-1 min-w-0">
            <span className="text-[10px] tracking-[0.12em] uppercase text-muted">{t}</span>
            <strong className="font-medium text-base truncate">{v}</strong>
          </div>
        ))}
      </div>

      {(paraSeparar > 0 || aguardando.length > 0) && (
        <div className="flex flex-col gap-2">
          {paraSeparar > 0 && (
            <span className="bg-[#E4EFE5] text-[#25502A] text-sm px-3 py-2">
              {paraSeparar === 1 ? '1 pedido pago esperando separar' : `${paraSeparar} pedidos pagos esperando separar`}
            </span>
          )}
          {aguardando.length > 0 && (
            <span className="bg-[#F3EFE6] text-[#6F675C] text-sm px-3 py-2">
              {aguardando.length === 1 ? '1 pedido aguardando pagamento' : `${aguardando.length} pedidos aguardando pagamento`}
            </span>
          )}
        </div>
      )}

      {porForma.size > 0 && (
        <div className="bg-white border border-line p-4 flex flex-col gap-2">
          <span className="text-xs tracking-[0.12em] uppercase text-muted">Por forma de pagamento</span>
          {[...porForma.entries()]
            .sort((a, b) => b[1] - a[1])
            .map(([f, v]) => (
              <div key={f} className="flex flex-col gap-1">
                <div className="flex justify-between text-sm">
                  <span>{f}</span>
                  <span>{dinheiro(v)}</span>
                </div>
                <div className="h-1.5 bg-[#EFEBE5]">
                  <div className="h-full bg-[#D4B377]" style={{ width: `${total ? (v / total) * 100 : 0}%` }} />
                </div>
              </div>
            ))}
        </div>
      )}

      {top.length > 0 && (
        <div className="bg-white border border-line p-4 flex flex-col gap-3">
          <span className="text-xs tracking-[0.12em] uppercase text-muted">Peças mais vendidas</span>
          {top.map(([nome, r], k) => (
            <div key={nome} className="flex items-center gap-3">
              <span className="w-5 text-sm text-muted">{k + 1}º</span>
              {r.foto && <img src={r.foto} alt="" className="w-9 h-12 object-cover shrink-0" />}
              <span className="flex-1 min-w-0 truncate text-sm">{nome}</span>
              <span className="text-xs text-muted shrink-0">{r.q}x</span>
              <span className="text-sm shrink-0">{dinheiro(r.v)}</span>
            </div>
          ))}
        </div>
      )}

      {vendas.length === 0 && <p className="text-sm text-muted text-center py-2">Nenhuma venda paga neste período.</p>}
    </section>
  )
}
