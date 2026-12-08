import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useConfig } from '../context/ConfigContext'
import { useSacola } from '../context/SacolaContext'
import { dinheiro } from '../lib/format'
import { abrirPagamento, buscarCep, buscarStatus, cotarFrete, gerarPix, pagarCartao, type DadosCheckout, type CupomAplicado, type OpcaoFrete, type RespostaPix, validarCupom } from '../lib/pedido'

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
    const d = { ...VAZIO, ...JSON.parse(localStorage.getItem(CHAVE) ?? '{}') }
    const salvo = (localStorage.getItem('elegancia-cep') ?? '').replace(/\D/g, '')
    if (!d.cep && salvo.length === 8) d.cep = salvo.replace(/(\d{5})(\d)/, '$1-$2')
    return d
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

  // CEP que veio da página da peça/sacola: completa o endereço sozinho
  useEffect(() => {
    if (d.cep.replace(/\D/g, '').length === 8 && !d.rua) aoMudarCep(d.cep)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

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

  // ---------- frete pelo CEP (Melhor Envio) ----------
  const porCep = config.frete_modo === 'melhorenvio'
  const [opcoesFrete, setOpcoesFrete] = useState<OpcaoFrete[] | null>(null)
  const [freteSel, setFreteSel] = useState<number | null>(null)
  const [calculando, setCalculando] = useState(false)
  const [erroFrete, setErroFrete] = useState('')
  const [semCotacao, setSemCotacao] = useState(false)
  const cepLimpo = d.cep.replace(/\D/g, '')
  const chaveItens = itens.map((i) => `${i.varianteId}:${i.quantidade}`).join(',')
  useEffect(() => {
    if (!porCep || entrega !== 'envio' || gratis || cepLimpo.length !== 8) {
      setOpcoesFrete(null)
      return
    }
    let ativo = true
    setCalculando(true)
    setErroFrete('')
    cotarFrete(
      cepLimpo,
      itens.map((i) => ({ varianteId: i.varianteId, quantidade: i.quantidade })),
    )
      .then((ops) => {
        if (!ativo) return
        if (ops === null) {
          setSemCotacao(true)
          setOpcoesFrete(null)
          return
        }
        setOpcoesFrete(ops)
        setFreteSel((atual) => (ops.some((o) => o.id === atual) ? atual : (ops[0]?.id ?? null)))
      })
      .catch((e: Error) => ativo && (setErroFrete(e.message), setOpcoesFrete([])))
      .finally(() => ativo && setCalculando(false))
    return () => {
      ativo = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [porCep, entrega, gratis, cepLimpo, chaveItens])

  const usaCep = porCep && !semCotacao
  const opcaoEscolhida = opcoesFrete?.find((o) => o.id === freteSel) ?? null
  const frete = entrega !== 'envio' || gratis ? 0 : usaCep ? (opcaoEscolhida?.preco ?? 0) : Number(config.frete_fixo) || 0
  // ---------- cupom de desconto ----------
  const [cupomTexto, setCupomTexto] = useState('')
  const [cupom, setCupom] = useState<CupomAplicado | null>(null)
  const [erroCupom, setErroCupom] = useState('')
  const [conferindoCupom, setConferindoCupom] = useState(false)
  async function aplicarCupom(codigo = cupomTexto) {
    const c = codigo.trim()
    if (!c) return
    setErroCupom('')
    setConferindoCupom(true)
    try {
      const r = await validarCupom(c, subtotal)
      setCupom(r)
      setCupomTexto(r.codigo)
    } catch (e) {
      setCupom(null)
      setErroCupom(e instanceof Error ? e.message : 'Cupom inválido.')
    } finally {
      setConferindoCupom(false)
    }
  }
  // se a sacola mudar, recalcula o desconto do cupom
  useEffect(() => {
    if (cupom) aplicarCupom(cupom.codigo)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subtotal])
  const desconto = cupom ? Math.min(cupom.desconto, subtotal) : 0
  const total = Math.round((subtotal - desconto + frete) * 100) / 100
  const freteOk = entrega !== 'envio' || gratis || !usaCep || !!opcaoEscolhida

  const formRef = useRef<HTMLFormElement>(null)
  const [forma, setForma] = useState<'pix' | 'cartao'>('pix')
  const [pix, setPix] = useState<RespostaPix | null>(null)
  const [copiado, setCopiado] = useState(false)
  const pedidoAberto = useRef<string | null>(null)
  const temCartao = !!config.mp_public_key

  function montarDados(): DadosCheckout {
    try {
      localStorage.setItem(CHAVE, JSON.stringify(d))
    } catch {
      /* sem armazenamento */
    }
    return {
      itens: itens.map((i) => ({ varianteId: i.varianteId, quantidade: i.quantidade })),
      cliente: { nome: d.nome, email: d.email, telefone: d.telefone, cpf: d.cpf },
      entrega,
      endereco:
        entrega === 'envio'
          ? { cep: d.cep, rua: d.rua, numero: d.numero, complemento: d.complemento, bairro: d.bairro, cidade: d.cidade, uf: d.uf }
          : undefined,
      observacao,
      origem: window.location.origin,
      pedido: pedidoAberto.current,
      frete_servico: usaCep ? freteSel : null,
      cupom: cupom?.codigo ?? null,
    }
  }
  const dadosOk = () => {
    if (!(formRef.current?.reportValidity() ?? false)) return false
    if (!freteOk) {
      setErro(cepLimpo.length === 8 ? 'Escolha a forma de envio.' : 'Preencha o CEP para calcular o frete.')
      return false
    }
    return true
  }
  const marcarPedido = (id: string) => {
    pedidoAberto.current = id
    try {
      sessionStorage.setItem('elegancia-pedido-aberto', id)
    } catch {
      /* ok */
    }
  }

  // se mudar algo que altera o valor, o Pix antigo não vale mais
  useEffect(() => {
    setPix(null)
  }, [total, entrega])

  async function gerarOPix() {
    setErro('')
    if (!dadosOk()) return
    setEnviando(true)
    try {
      const r = await gerarPix(montarDados())
      marcarPedido(r.pedido)
      setPix(r)
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Não foi possível gerar o Pix.')
    } finally {
      setEnviando(false)
    }
  }

  // enquanto o Pix está na tela, confere se já foi pago
  useEffect(() => {
    if (!pix) return
    let ativo = true
    const t = window.setInterval(async () => {
      try {
        const s = await buscarStatus(pix.pedido)
        if (ativo && s.status !== 'aguardando_pagamento' && s.status !== 'cancelado') {
          window.clearInterval(t)
          navigate(`/pedido/${pix.pedido}`)
        }
      } catch {
        /* tenta de novo */
      }
    }, 4000)
    return () => {
      ativo = false
      window.clearInterval(t)
    }
  }, [pix, navigate])

  async function copiarPix() {
    if (!pix) return
    try {
      await navigator.clipboard.writeText(pix.pix.codigo)
    } catch {
      const ta = document.createElement('textarea')
      ta.value = pix.pix.codigo
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      ta.remove()
    }
    setCopiado(true)
    window.setTimeout(() => setCopiado(false), 2500)
  }

  // ---------- cartão (formulário seguro do Mercado Pago dentro do site) ----------
  const [cartaoPronto, setCartaoPronto] = useState(false)
  const dadosRef = useRef(montarDados)
  dadosRef.current = montarDados
  useEffect(() => {
    if (forma !== 'cartao' || !temCartao || total <= 0) return
    let controle: { unmount?: () => void } | null = null
    let cancelado = false
    setCartaoPronto(false)
    carregarSdkMP()
      .then(async () => {
        if (cancelado) return
        const mp = new window.MercadoPago!(config.mp_public_key!, { locale: 'pt-BR' })
        controle = await mp.bricks().create('cardPayment', 'cartao-mp', {
          initialization: { amount: Math.round(total * 100) / 100, payer: { email: d.email || undefined } },
          customization: { paymentMethods: { maxInstallments: 18 }, visual: { hidePaymentButton: false } },
          callbacks: {
            onReady: () => setCartaoPronto(true),
            onError: (e: unknown) => console.error('cartão', e),
            onSubmit: (dadosCartao: unknown) =>
              new Promise<void>((ok, falha) => {
                setErro('')
                if (!dadosOk()) {
                  setErro('Preencha seus dados e o endereço antes de pagar.')
                  return falha()
                }
                pagarCartao(dadosRef.current(), dadosCartao)
                  .then((r) => {
                    marcarPedido(r.pedido)
                    if (r.status === 'approved' || r.status === 'in_process' || r.status === 'pending') {
                      ok()
                      navigate(`/pedido/${r.pedido}?payment_id=${r.pagamento}`)
                    } else {
                      setErro(MOTIVO[r.detalhe] ?? 'O cartão não foi aprovado. Confira os dados ou tente outro cartão.')
                      falha()
                    }
                  })
                  .catch((err: Error & { pedido?: string }) => {
                    if (err.pedido) pedidoAberto.current = err.pedido
                    setErro(err.message)
                    falha()
                  })
              }),
          },
        })
        if (cancelado) controle?.unmount?.()
      })
      .catch(() => setErro('Não foi possível carregar o pagamento com cartão. Use o Pix ou tente de novo.'))
    return () => {
      cancelado = true
      controle?.unmount?.()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [forma, temCartao, total])

  async function outrasFormas() {
    setErro('')
    if (!dadosOk()) return
    setEnviando(true)
    try {
      const r = await abrirPagamento(montarDados())
      marcarPedido(r.pedido)
      window.location.href = r.url
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Não foi possível abrir o pagamento.')
      setEnviando(false)
    }
  }

  function pagar(e: FormEvent) {
    e.preventDefault()
    if (forma === 'pix') gerarOPix()
  }

  if (itens.length === 0) return null

  return (
    <section className="max-w-5xl mx-auto px-4 py-8 animar-entrada">
      <Link to="/sacola" className="text-xs underline text-muted">
        ← Voltar para a sacola
      </Link>
      <h1 className="font-serif text-4xl mt-3 mb-6">Finalizar compra</h1>

      <div className="grid md:grid-cols-[1fr_340px] gap-8 md:gap-10 items-start">
        <form ref={formRef} onSubmit={pagar} className="flex flex-col gap-8 min-w-0">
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
                <input
                  className={campo}
                  inputMode="numeric"
                  required={entrega === 'envio'}
                  pattern="\d{3}\.\d{3}\.\d{3}-\d{2}"
                  title="CPF com 11 números"
                  value={d.cpf}
                  onChange={(e) => set('cpf', mascaraCpf(e.target.value))}
                  placeholder="000.000.000-00"
                />
              </label>
            </div>
          </fieldset>

          <fieldset className="flex flex-col gap-4 min-w-0">
            <legend className="font-serif text-2xl mb-4">Entrega</legend>
            <div className="flex flex-col gap-2">
              <label className={`flex items-center gap-3 border p-4 min-h-[60px] ${entrega === 'envio' ? 'border-ink' : 'border-[#DDD8D0]'}`}>
                <input type="radio" name="entrega" className="w-5 h-5 accent-ink" checked={entrega === 'envio'} onChange={() => setEntrega('envio')} />
                <span className="flex-1 text-sm">Receber em casa</span>
                <span className="text-sm">{gratis ? 'Grátis' : usaCep ? 'pelo CEP' : !Number(config.frete_fixo) ? 'Grátis' : dinheiro(Number(config.frete_fixo))}</span>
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
                {usaCep && !gratis && (
                  <div className="flex flex-col gap-2" aria-live="polite">
                    {calculando && <span className="text-xs text-muted">Calculando frete…</span>}
                    {erroFrete && <span className="text-xs text-[#A3361F]">{erroFrete}</span>}
                    {!calculando &&
                      opcoesFrete?.map((o) => (
                        <label
                          key={o.id}
                          className={`flex items-center gap-3 border p-3 min-h-[56px] ${freteSel === o.id ? 'border-ink' : 'border-[#DDD8D0]'}`}
                        >
                          <input type="radio" name="frete" className="w-5 h-5 accent-ink" checked={freteSel === o.id} onChange={() => setFreteSel(o.id)} />
                          <span className="flex-1 min-w-0 text-sm">
                            {o.nome}
                            <span className="block text-xs text-muted">
                              Chega em até {o.prazo} {o.prazo === 1 ? 'dia útil' : 'dias úteis'}
                            </span>
                          </span>
                          <span className="text-sm">{dinheiro(o.preco)}</span>
                        </label>
                      ))}
                  </div>
                )}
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
        </form>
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
            {cupom && desconto > 0 && (
              <div className="flex justify-between text-[#2F6B3A]">
                <span>Cupom {cupom.codigo}</span>
                <span>−{dinheiro(desconto)}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span>Frete</span>
              <span>{frete ? dinheiro(frete) : entrega === 'envio' && usaCep && !gratis ? (cepLimpo.length === 8 ? '—' : 'informe o CEP') : 'Grátis'}</span>
            </div>
            <div className="flex justify-between text-base pt-2">
              <span>Total</span>
              <strong className="font-medium">{dinheiro(total)}</strong>
            </div>
          </div>
          <div className="border-t border-[#DDD3C3] pt-4 flex flex-col gap-2">
            <span className="text-xs tracking-[0.1em] uppercase text-muted">Cupom de desconto</span>
            {cupom ? (
              <div className="flex items-center justify-between gap-3 bg-white border border-[#2F6B3A] px-3 py-2.5">
                <span className="text-sm min-w-0">
                  <strong className="font-medium tracking-[0.08em]">{cupom.codigo}</strong>
                  <span className="block text-xs text-[#2F6B3A]">
                    {cupom.tipo === 'percentual' ? `${cupom.valor}% de desconto` : `${dinheiro(cupom.valor)} de desconto`} aplicado
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setCupom(null)
                    setCupomTexto('')
                  }}
                  className="text-xs underline shrink-0 min-h-[40px]"
                >
                  Remover
                </button>
              </div>
            ) : (
              <div className="flex gap-2">
                <input
                  value={cupomTexto}
                  onChange={(e) => {
                    setCupomTexto(e.target.value.toUpperCase())
                    setErroCupom('')
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      aplicarCupom()
                    }
                  }}
                  placeholder="Digite o cupom"
                  aria-label="Cupom de desconto"
                  autoCapitalize="characters"
                  className={`${campo} uppercase tracking-[0.08em]`}
                />
                <button
                  type="button"
                  onClick={() => aplicarCupom()}
                  disabled={conferindoCupom || !cupomTexto.trim()}
                  className="shrink-0 px-4 bg-ink text-white text-xs uppercase tracking-[0.12em] disabled:opacity-50"
                >
                  {conferindoCupom ? '…' : 'Aplicar'}
                </button>
              </div>
            )}
            {erroCupom && <span className="text-xs text-[#A3361F]">{erroCupom}</span>}
          </div>
          <div className="border-t border-[#DDD3C3] pt-4 flex flex-col gap-3">
            <span className="font-serif text-xl">Pagamento</span>
            <div className="grid grid-cols-2 gap-2" role="tablist">
              {(['pix', ...(temCartao ? ['cartao'] : [])] as ('pix' | 'cartao')[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  role="tab"
                  aria-selected={forma === f}
                  onClick={() => {
                    setErro('')
                    setForma(f)
                  }}
                  className={`min-h-[48px] border text-sm ${forma === f ? 'bg-ink text-white border-ink' : 'bg-white border-[#CFCAC2]'}`}
                >
                  {f === 'pix' ? 'Pix' : 'Cartão de crédito'}
                </button>
              ))}
            </div>

            {forma === 'pix' &&
              (pix ? (
                <div className="flex flex-col items-center gap-3 bg-white p-4">
                  <img src={`data:image/png;base64,${pix.pix.imagem}`} alt="QR Code do Pix" className="w-52 h-52" />
                  <p className="text-xs text-muted text-center">
                    Abra o app do seu banco, escolha <strong>Pix › Ler QR Code</strong> ou use o código abaixo.
                  </p>
                  <button
                    type="button"
                    onClick={copiarPix}
                    className="w-full min-h-[52px] bg-ink text-white text-xs tracking-[0.14em] uppercase"
                  >
                    {copiado ? 'Código copiado ✓' : 'Copiar código Pix'}
                  </button>
                  <span className="text-[11px] text-muted break-all line-clamp-2">{pix.pix.codigo}</span>
                  <span className="text-sm flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-[#C9A227] animate-pulse" aria-hidden="true" />
                    Aguardando o pagamento…
                  </span>
                  <span className="text-[11px] text-muted text-center">Assim que o Pix cair, esta página avisa sozinha. Vale por 30 minutos.</span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={gerarOPix}
                  disabled={enviando}
                  className="min-h-[56px] bg-ink text-white text-xs tracking-[0.16em] uppercase disabled:bg-[#8F887E]"
                >
                  {enviando ? 'Gerando Pix…' : `Pagar ${dinheiro(total)} no Pix`}
                </button>
              ))}

            {forma === 'cartao' && (
              <div className="bg-white min-h-[120px]">
                {!cartaoPronto && <p className="text-xs text-muted p-4">Carregando pagamento seguro…</p>}
                <div id="cartao-mp" />
              </div>
            )}

            {erro && (
              <p role="alert" className="text-sm text-[#A3361F]">
                {erro}
              </p>
            )}

            <button type="button" onClick={outrasFormas} disabled={enviando} className="text-xs underline text-muted min-h-[40px]">
              Pagar com boleto ou pelo app do Mercado Pago
            </button>
            <p className="text-[11px] text-muted text-center leading-relaxed">Pagamento seguro processado pelo Mercado Pago.</p>
          </div>
        </aside>
      </div>
    </section>
  )
}

/* ---------- SDK do Mercado Pago (carrega uma vez só) ---------- */
declare global {
  interface Window {
    MercadoPago?: new (chave: string, opcoes?: object) => {
      bricks: () => { create: (tipo: string, id: string, config: object) => Promise<{ unmount?: () => void }> }
    }
  }
}
let sdkMP: Promise<void> | null = null
function carregarSdkMP(): Promise<void> {
  if (window.MercadoPago) return Promise.resolve()
  if (!sdkMP) {
    sdkMP = new Promise((ok, falha) => {
      const s = document.createElement('script')
      s.src = 'https://sdk.mercadopago.com/js/v2'
      s.async = true
      s.onload = () => ok()
      s.onerror = () => {
        sdkMP = null
        falha(new Error('sdk'))
      }
      document.head.appendChild(s)
    })
  }
  return sdkMP
}

const MOTIVO: Record<string, string> = {
  cc_rejected_insufficient_amount: 'Cartão sem limite suficiente. Tente outro cartão ou o Pix.',
  cc_rejected_bad_filled_security_code: 'Código de segurança (CVV) incorreto.',
  cc_rejected_bad_filled_date: 'Data de validade incorreta.',
  cc_rejected_bad_filled_card_number: 'Número do cartão incorreto.',
  cc_rejected_bad_filled_other: 'Confira os dados do cartão.',
  cc_rejected_call_for_authorize: 'O banco pediu autorização. Ligue para o seu banco e tente de novo.',
  cc_rejected_card_disabled: 'Cartão bloqueado. Ligue para o seu banco ou use outro cartão.',
  cc_rejected_duplicated_payment: 'Você já fez um pagamento igual. Confira seu e-mail ou use outro cartão.',
  cc_rejected_high_risk: 'O pagamento foi recusado por segurança. Tente o Pix ou outro cartão.',
  cc_rejected_max_attempts: 'Muitas tentativas. Use outro cartão ou o Pix.',
  cc_rejected_other_reason: 'O banco recusou o pagamento. Tente outro cartão ou o Pix.',
}
