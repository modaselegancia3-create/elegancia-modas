import { useEffect, useState } from 'react'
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
  total: number
  forma_pagamento: string | null
  status: Status
  mp_status: string | null
  mp_payment_id: string | null
  codigo_rastreio: string | null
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

  const f = FILTROS.find((x) => x.id === filtro)!
  const visiveis = (lista ?? []).filter((p) => !f.status || f.status.includes(p.status))

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-serif text-3xl">Pedidos</h1>
        <button type="button" onClick={carregar} className="min-h-[44px] px-4 border border-ink text-xs uppercase tracking-[0.12em]">
          Atualizar
        </button>
      </div>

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
