import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { dinheiro } from '../../lib/format'

type Cupom = {
  id: string
  codigo: string
  tipo: 'percentual' | 'valor'
  valor: number
  limite_usos: number | null
  usos: number
  validade: string | null
  minimo: number | null
  ativo: boolean
  criado_em: string
}

const campo = 'border border-[#CFCAC2] bg-white px-3 py-3 text-base w-full min-w-0 rounded-none outline-none focus:border-ink'
const rotulo = 'flex flex-col gap-1.5 text-xs tracking-[0.1em] uppercase text-muted min-w-0'
const hoje = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
const dataBR = (d: string) => d.split('-').reverse().join('/')

function Escolha({ ativo, onClick, children }: { ativo: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={ativo}
      className={`flex-1 min-h-[44px] px-3 border text-sm ${ativo ? 'bg-ink text-white border-ink' : 'bg-white border-[#CFCAC2]'}`}
    >
      {children}
    </button>
  )
}

function situacao(c: Cupom): { t: string; cor: string } {
  if (!c.ativo) return { t: 'Pausado', cor: 'bg-[#EEE] text-[#666]' }
  if (c.validade && hoje() > c.validade) return { t: 'Vencido', cor: 'bg-[#F6E3DE] text-[#A3361F]' }
  if (c.limite_usos && c.usos >= c.limite_usos) return { t: 'Esgotado', cor: 'bg-[#F6E3DE] text-[#A3361F]' }
  return { t: 'Ativo', cor: 'bg-[#E3EFE5] text-[#2F6B3A]' }
}

/** Criação e lista de cupons. Fica dentro de Aparência (sem <form> próprio, porque Aparência já é um formulário). */
export function PainelCupons() {
  const [lista, setLista] = useState<Cupom[] | null>(null)
  const [msg, setMsg] = useState('')
  const [salvando, setSalvando] = useState(false)

  // formulário
  const [codigo, setCodigo] = useState('')
  const [tipo, setTipo] = useState<'percentual' | 'valor'>('percentual')
  const [valor, setValor] = useState('')
  const [ilimitado, setIlimitado] = useState(true)
  const [quantidade, setQuantidade] = useState('')
  const [semPrazo, setSemPrazo] = useState(true)
  const [validade, setValidade] = useState('')
  const [minimo, setMinimo] = useState('')

  async function carregar() {
    const { data, error } = await supabase.from('cupons').select('*').order('criado_em', { ascending: false })
    if (error) setMsg('Erro ao carregar os cupons.')
    else setLista(data as Cupom[])
  }
  useEffect(() => {
    carregar()
  }, [])

  const num = (v: string) => Number(v.replace(/\./g, '').replace(',', '.'))

  async function criar() {
    setMsg('')
    const cod = codigo.trim().toUpperCase().replace(/\s+/g, '')
    const v = num(valor)
    if (cod.length < 3) return setMsg('O código precisa ter pelo menos 3 letras.')
    if (!v || v <= 0) return setMsg('Informe o valor do desconto.')
    if (tipo === 'percentual' && v >= 100) return setMsg('O desconto em % precisa ser menor que 100.')
    const qtd = Math.floor(num(quantidade))
    if (!ilimitado && (!qtd || qtd < 1)) return setMsg('Informe quantos cupons podem ser usados.')
    if (!semPrazo && !validade) return setMsg('Escolha a data final do cupom.')
    const min = minimo.trim() ? num(minimo) : null
    setSalvando(true)
    const { error } = await supabase.from('cupons').insert({
      codigo: cod,
      tipo,
      valor: v,
      limite_usos: ilimitado ? null : qtd,
      validade: semPrazo ? null : validade,
      minimo: min && min > 0 ? min : null,
    })
    setSalvando(false)
    if (error) {
      setMsg(error.code === '23505' ? 'Já existe um cupom com esse código.' : 'Não foi possível criar o cupom.')
      return
    }
    setCodigo('')
    setValor('')
    setQuantidade('')
    setValidade('')
    setMinimo('')
    setMsg(`Cupom ${cod} criado!`)
    carregar()
  }

  async function alternar(c: Cupom) {
    await supabase.from('cupons').update({ ativo: !c.ativo }).eq('id', c.id)
    carregar()
  }

  async function excluir(c: Cupom) {
    if (!window.confirm(`Excluir o cupom ${c.codigo}?`)) return
    await supabase.from('cupons').delete().eq('id', c.id)
    carregar()
  }

  return (
    <div className="flex flex-col gap-5 min-w-0">
      <div
        className="bg-[#FAF8F5] border border-line p-4 flex flex-col gap-4"
        onKeyDown={(e) => {
          // Enter aqui cria o cupom, não salva a Aparência
          if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
            e.preventDefault()
            criar()
          }
        }}
      >
        <h3 className="font-serif text-xl">Novo cupom</h3>

        <label className={rotulo}>
          Código do cupom
          <input
            value={codigo}
            onChange={(e) => setCodigo(e.target.value.toUpperCase().replace(/\s+/g, ''))}
            placeholder="Ex.: BEMVINDA10"
            maxLength={30}
            autoCapitalize="characters"
            className={`${campo} uppercase tracking-[0.08em]`}
          />
        </label>

        <div className={rotulo}>
          Tipo de desconto
          <div className="flex gap-2">
            <Escolha ativo={tipo === 'percentual'} onClick={() => setTipo('percentual')}>
              Porcentagem (%)
            </Escolha>
            <Escolha ativo={tipo === 'valor'} onClick={() => setTipo('valor')}>
              Valor (R$)
            </Escolha>
          </div>
        </div>

        <label className={rotulo}>
          {tipo === 'percentual' ? 'Desconto em %' : 'Desconto em R$'}
          <input
            value={valor}
            onChange={(e) => setValor(e.target.value.replace(/[^\d,.]/g, ''))}
            inputMode="decimal"
            placeholder={tipo === 'percentual' ? 'Ex.: 10' : 'Ex.: 20,00'}
            className={campo}
          />
        </label>

        <div className={rotulo}>
          Quantos cupons
          <div className="flex gap-2">
            <Escolha ativo={ilimitado} onClick={() => setIlimitado(true)}>
              Ilimitado
            </Escolha>
            <Escolha ativo={!ilimitado} onClick={() => setIlimitado(false)}>
              Quantidade
            </Escolha>
          </div>
          {!ilimitado && (
            <input
              value={quantidade}
              onChange={(e) => setQuantidade(e.target.value.replace(/\D/g, ''))}
              inputMode="numeric"
              placeholder="Ex.: 50 (vale para as 50 primeiras compras)"
              className={campo}
            />
          )}
        </div>

        <div className={rotulo}>
          Até quando
          <div className="flex gap-2">
            <Escolha ativo={semPrazo} onClick={() => setSemPrazo(true)}>
              Sem prazo
            </Escolha>
            <Escolha ativo={!semPrazo} onClick={() => setSemPrazo(false)}>
              Até uma data
            </Escolha>
          </div>
          {!semPrazo && <input type="date" value={validade} min={hoje()} onChange={(e) => setValidade(e.target.value)} className={campo} />}
        </div>

        <label className={rotulo}>
          Compra mínima (opcional)
          <input
            value={minimo}
            onChange={(e) => setMinimo(e.target.value.replace(/[^\d,.]/g, ''))}
            inputMode="decimal"
            placeholder="Ex.: 150,00 — deixe vazio para qualquer valor"
            className={campo}
          />
        </label>

        {msg && <p className="text-sm">{msg}</p>}

        <button type="button" onClick={criar} disabled={salvando} className="min-h-[48px] bg-ink text-white text-xs uppercase tracking-[0.14em] disabled:opacity-50">
          {salvando ? 'Salvando…' : 'Criar cupom'}
        </button>
      </div>

      <h3 className="font-serif text-xl">Cupons criados</h3>
      {lista === null ? (
        <p className="text-sm text-muted">Carregando…</p>
      ) : lista.length === 0 ? (
        <p className="text-sm text-muted">Nenhum cupom ainda.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {lista.map((c) => {
            const s = situacao(c)
            return (
              <li key={c.id} className="bg-white border border-line p-4 flex flex-col gap-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <strong className="font-medium tracking-[0.08em]">{c.codigo}</strong>
                      <span className={`text-[11px] px-2 py-0.5 rounded-full ${s.cor}`}>{s.t}</span>
                    </div>
                    <span className="block text-sm mt-1">
                      {c.tipo === 'percentual' ? `${Number(c.valor)}% de desconto` : `${dinheiro(Number(c.valor))} de desconto`}
                      {c.minimo ? ` · compras acima de ${dinheiro(Number(c.minimo))}` : ''}
                    </span>
                    <span className="block text-xs text-muted mt-0.5">
                      Usados: {c.usos}
                      {c.limite_usos ? ` de ${c.limite_usos}` : ' (ilimitado)'} · {c.validade ? `até ${dataBR(c.validade)}` : 'sem prazo'}
                    </span>
                  </div>
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => alternar(c)} className="flex-1 min-h-[40px] border border-ink text-xs uppercase tracking-[0.12em]">
                    {c.ativo ? 'Pausar' : 'Ativar'}
                  </button>
                  <button type="button" onClick={() => excluir(c)} className="min-h-[40px] px-4 border border-[#A3361F] text-[#A3361F] text-xs uppercase tracking-[0.12em]">
                    Excluir
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

/** Página antiga /admin/cupons (continua funcionando). */
export default function Cupons() {
  return (
    <div className="flex flex-col gap-5 max-w-2xl">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-serif text-3xl">Cupons</h1>
        <Link to="/admin/aparencia" className="text-xs underline">
          Ir para Aparência
        </Link>
      </div>
      <PainelCupons />
    </div>
  )
}
