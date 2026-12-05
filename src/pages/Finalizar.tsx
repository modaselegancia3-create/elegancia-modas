import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useConfig } from '../context/ConfigContext'
import { useSacola } from '../context/SacolaContext'
import { dinheiro } from '../lib/format'
import { abrirPagamento, buscarCep } from '../lib/pedido'

const campo = 'border border-[#CFCAC2] bg-white px-3 py-3 text-base w-full min-w-0 rounded-none outline-none focus:border-ink'
const rotulo = 'flex flex-col gap-1.5 text-xs tracking-[0.1em] uppercase text-muted min-w-0'
const CHAVE = 'elegancia-dados-compra'

function mascaraTel(v: string) {
  const d = v.replace(/\D/g, '').slice(0, 11)
  if (d.length <= 2) return d
  if (d.length <= 7) return `(${d.slice(0, 2)}) ${d.slice(2)}`
  return `(${d.slice(0, 2)}) ${d.slice(2, d.length - 4)}-${d.slice(-4)}`
}
const mascaraCpf = (v: string) =>
  v.replace(/\D/g, '').slice(0, 11).replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2')
const mascaraCep = (v: string) => v.replace(/\D/g, '').slice(0, 8).replace(/(\d{5})(\d)/, '$1-$2')

type Dados = {
  nome: string
  email: string
  telefone: string
  cpf: string
  cep: string
  rua: string
  numero: string
  complemento: string
  bairro: string
  cidade: string
  uf: string
}
const VAZIO: Dados = { nome: '', email: '', telefone: '', cpf: '', cep: '', rua: '', numero: '', complemento: '', bairro: '', cidade: '', uf: '' }

function carregar(): Dados {
  try {
    return { ...VAZIO, ...JSON.parse(localStorage.getItem(CHAVE) ?? '{}') }
  } catch {
    return VAZIO
  }
}

export default function Finalizar() {
  const { itens, subtotal } = useSacola()
  const { config } = useConfig()
  const navigate = useNavigate()
  const [d, setD] = useState<Dados>(carregar)
  const [entrega, setEntrega] = useState<'envio' | 'retirada'>('envio')
  const [observacao, setObservacao] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState('')
  const [buscandoCep, setBuscandoCep] = useState(false)

  useEffect(() => {
    if (itens.length === 0) navigate('/sacola', { replace: true })
  }, [itens.length, navigate])

  const set = (k: keyof Dados, v: string) => setD((x) => ({ ...x, [k]: v }))

  async function aoMudarCep(v: string) {
    const m = mascaraCep(v)
    set('cep', m)
    if (m.replace(/\D/g, '').length === 8) {
      setBuscandoCep(true)
      const r = await buscarCep(m)
      setBuscandoCep(false)
      if (r) setD((x) => ({ ...x, rua: r.rua || x.rua, bairro: r.bairro || x.bairro, cidade: r.cidade, uf: r.uf }))
    }
  }

  const gratis = !!config.frete_gratis_acima && subtotal >= Number(config.frete_gratis_acima)
  const frete = entrega === 'envio' && !gratis ? Number(config.frete_fixo) || 0 : 0
  const total = subtotal + frete

  async function pagar(e: FormEvent) {
    e.preventDefault()
    setErro('')
    setEnviando(true)
    try {
      localStorage.setItem(CHAVE, JSON.stringify(d))
    } catch {
      /* sem armazenamento */
    }
    try {
      const r = await abrirPagamento({
        itens: itens.map((i) => ({ varianteId: i.varianteId, quantidade: i.quantidade })),
        cliente: { nome: d.nome, email: d.email, telefone: d.telefone, cpf: d.cpf },
        entrega,
        endereco:
          entrega === 'envio'
            ? { cep: d.cep, rua: d.rua, numero: d.numero, complemento: d.complemento, bairro: d.bairro, cidade: d.cidade, uf: d.uf }
            : undefined,
        observacao,
        origem: window.location.origin,
      })
      try {
        sessionStorage.setItem('elegancia-pedido-aberto', r.pedido)
      } catch {
        /* ok */
      }
      window.location.href = r.url
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Não foi possível abrir o pagamento.')
      setEnviando(false)
    }
  }

  if (itens.length === 0) return null

  return (
    <section className="max-w-5xl mx-auto px-4 py-8 animar-entrada">
      <Link to="/sacola" className="text-xs underline text-muted">
        ← Voltar para a sacola
      </Link>
      <h1 className="font-serif text-4xl mt-3 mb-6">Finalizar compra</h1>

      <form onSubmit={pagar} className="grid md:grid-cols-[1fr_340px] gap-8 md:gap-10 items-start">
        <div className="flex flex-col gap-8 min-w-0">
          <fieldset className="flex flex-col gap-4 min-w-0">
            <legend className="font-serif text-2xl mb-4">Seus dados</legend>
            <label className={rotulo}>
              Nome completo
              <input className={campo} required autoComplete="name" value={d.nome} onChange={(e) => set('nome', e.target.value)} />
            </label>
            <label className={rotulo}>
              E-mail
              <input className={campo} required type="email" autoComplete="email" inputMode="email" value={d.email} onChange={(e) => set('email', e.target.value)} />
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className={rotulo}>
                WhatsApp
                <input
                  className={campo}
                  required
                  autoComplete="tel"
                  inputMode="tel"
                  value={d.telefone}
                  onChange={(e) => set('telefone', mascaraTel(e.target.value))}
                  placeholder="(64) 99999-9999"
                />
              </label>
              <label className={rotulo}>
                CPF
                <input className={campo} inputMode="numeric" value={d.cpf} onChange={(e) => set('cpf', mascaraCpf(e.target.value))} placeholder="000.000.000-00" />
              </label>
            </div>
          </fieldset>

          <fieldset className="flex flex-col gap-4 min-w-0">
            <legend className="font-serif text-2xl mb-4">Entrega</legend>
            <div className="flex flex-col gap-2">
              <label className={`flex items-center gap-3 border p-4 min-h-[60px] ${entrega === 'envio' ? 'border-ink' : 'border-[#DDD8D0]'}`}>
                <input type="radio" name="entrega" className="w-5 h-5 accent-ink" checked={entrega === 'envio'} onChange={() => setEntrega('envio')} />
                <span className="flex-1 text-sm">Receber em casa</span>
                <span className="text-sm">{gratis || !Number(config.frete_fixo) ? 'Grátis' : dinheiro(Number(config.frete_fixo))}</span>
              </label>
              {config.retirada_ativa && (
                <label className={`flex items-center gap-3 border p-4 min-h-[60px] ${entrega === 'retirada' ? 'border-ink' : 'border-[#DDD8D0]'}`}>
                  <input type="radio" name="entrega" className="w-5 h-5 accent-ink" checked={entrega === 'retirada'} onChange={() => setEntrega('retirada')} />
                  <span className="flex-1 text-sm">{config.retirada_texto || 'Retirar na loja'}</span>
                  <span className="text-sm">Grátis</span>
                </label>
              )}
            </div>

            {entrega === 'envio' && (
              <div className="flex flex-col gap-4">
                <label className={`${rotulo} max-w-[220px]`}>
                  CEP {buscandoCep && <span className="normal-case tracking-normal">buscando…</span>}
                  <input
                    className={campo}
                    required
                    inputMode="numeric"
                    autoComplete="postal-code"
                    value={d.cep}
                    onChange={(e) => aoMudarCep(e.target.value)}
                    placeholder="00000-000"
                  />
                </label>
                <label className={rotulo}>
                  Rua
                  <input className={campo} required autoComplete="address-line1" value={d.rua} onChange={(e) => set('rua', e.target.value)} />
                </label>
                <div className="grid grid-cols-[110px_1fr] gap-4">
                  <label className={rotulo}>
                    Número
                    <input className={campo} required value={d.numero} onChange={(e) => set('numero', e.target.value)} />
                  </label>
                  <label className={rotulo}>
                    Complemento
                    <input className={campo} value={d.complemento} onChange={(e) => set('complemento', e.target.value)} placeholder="Opcional" />
                  </label>
                </div>
                <label className={rotulo}>
                  Bairro
                  <input className={campo} required value={d.bairro} onChange={(e) => set('bairro', e.target.value)} />
                </label>
                <div className="grid grid-cols-[1fr_80px] gap-4">
                  <label className={rotulo}>
                    Cidade
                    <input className={campo} required value={d.cidade} onChange={(e) => set('cidade', e.target.value)} />
                  </label>
                  <label className={rotulo}>
                    UF
                    <input className={campo} required maxLength={2} value={d.uf} onChange={(e) => set('uf', e.target.value.toUpperCase())} />
                  </label>
                </div>
              </div>
            )}
            <label className={rotulo}>
              Observação
              <textarea className={`${campo} min-h-[70px]`} value={observacao} onChange={(e) => setObservacao(e.target.value)} placeholder="Opcional" />
            </label>
          </fieldset>
        </div>

        <aside className="bg-cream p-5 md:p-6 flex flex-col gap-4 md:sticky md:top-28">
          <h2 className="font-serif text-2xl">Seu pedido</h2>
          <ul className="flex flex-col gap-3">
            {itens.map((i) => (
              <li key={i.varianteId} className="flex gap-3 items-center">
                <img src={i.foto} alt="" className="w-12 h-16 object-cover bg-[#F3F1EE] shrink-0" />
                <div className="flex-1 min-w-0 text-xs">
                  <span className="block truncate text-sm">{i.nome}</span>
                  <span className="text-muted">
                    {i.cor} · {i.tamanho} · {i.quantidade}x
                  </span>
                </div>
                <span className="text-sm">{dinheiro(i.preco * i.quantidade)}</span>
              </li>
            ))}
          </ul>
          <div className="border-t border-[#DDD3C3] pt-4 flex flex-col gap-2 text-sm">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span>{dinheiro(subtotal)}</span>
            </div>
            <div className="flex justify-between">
              <span>Frete</span>
              <span>{frete ? dinheiro(frete) : 'Grátis'}</span>
            </div>
            <div className="flex justify-between text-base pt-2">
              <span>Total</span>
              <strong className="font-medium">{dinheiro(total)}</strong>
            </div>
          </div>
          {erro && (
            <p role="alert" className="text-sm text-[#A3361F]">
              {erro}
            </p>
          )}
          <button
            type="submit"
            disabled={enviando}
            className="min-h-[56px] bg-ink text-white text-xs tracking-[0.16em] uppercase disabled:bg-[#8F887E]"
          >
            {enviando ? 'Abrindo pagamento…' : 'Ir para o pagamento'}
          </button>
          <p className="text-xs text-muted text-center leading-relaxed">
            Pagamento seguro pelo Mercado Pago: Pix, cartão em até 18x ou boleto.
          </p>
        </aside>
      </form>
    </section>
  )
}
