import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useConfig } from '../context/ConfigContext'
import { useSacola } from '../context/SacolaContext'
import { dinheiro } from '../lib/format'
import { buscarStatus, type StatusPedido } from '../lib/pedido'
import { linkWhats } from '../lib/whatsapp'

export default function Pedido() {
  const { id = '' } = useParams()
  const [params] = useSearchParams()
  const { limpar } = useSacola()
  const { config } = useConfig()
  const [p, setP] = useState<StatusPedido | null>(null)
  const [erro, setErro] = useState('')
  const pagamento = params.get('payment_id') ?? params.get('collection_id')
  const voltouSemPagar = params.get('status') === 'null' || params.get('collection_status') === 'null'

  useEffect(() => {
    let ativo = true
    let vezes = 0
    let timer: number | undefined
    async function olhar() {
      try {
        const s = await buscarStatus(id, vezes === 0 ? pagamento : null)
        if (!ativo) return
        setP(s)
        if (s.status !== 'aguardando_pagamento' && s.status !== 'cancelado') limparSacola()
        // enquanto aguarda (ex.: Pix), confere de novo a cada 5s por alguns minutos
        if (s.status === 'aguardando_pagamento' && vezes++ < 60) timer = window.setTimeout(olhar, 5000)
      } catch (e) {
        if (ativo) setErro(e instanceof Error ? e.message : 'Pedido não encontrado')
      }
    }
    function limparSacola() {
      try {
        if (sessionStorage.getItem('elegancia-pedido-aberto') === id) {
          sessionStorage.removeItem('elegancia-pedido-aberto')
          limpar()
        }
      } catch {
        /* ok */
      }
    }
    olhar()
    return () => {
      ativo = false
      window.clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  if (erro) {
    return (
      <section className="max-w-xl mx-auto px-4 py-20 text-center">
        <h1 className="font-serif text-3xl mb-4">Pedido não encontrado</h1>
        <Link to="/" className="underline text-sm">
          Voltar para a loja
        </Link>
      </section>
    )
  }
  if (!p) return <div className="py-24 text-center text-sm text-muted">Carregando seu pedido…</div>

  const pago = ['pago', 'separando', 'enviado', 'entregue'].includes(p.status)
  const aguardando = p.status === 'aguardando_pagamento'
  const recusado = aguardando && p.mp_status === 'rejected'
  const msgWhats = `Olá! Fiz o pedido nº ${p.numero} no site.`

  return (
    <section className="max-w-xl mx-auto px-4 py-12 animar-entrada">
      <div className="flex flex-col items-center text-center gap-3">
        <div
          className={`w-16 h-16 rounded-full flex items-center justify-center text-2xl ${
            pago ? 'bg-[#E4EFE5] text-[#25502A]' : p.status === 'cancelado' || recusado ? 'bg-[#F6E3DE] text-[#A3361F]' : 'bg-cream text-ink'
          }`}
          aria-hidden="true"
        >
          {pago ? '✓' : p.status === 'cancelado' || recusado ? '!' : '…'}
        </div>
        <span className="text-xs tracking-[0.2em] uppercase text-muted">Pedido nº {p.numero}</span>
        <h1 className="font-serif text-3xl md:text-4xl">
          {pago
            ? `Obrigada, ${p.nome}!`
            : p.status === 'cancelado'
              ? 'Pedido cancelado'
              : recusado
                ? 'Pagamento não aprovado'
                : voltouSemPagar
                  ? 'Pagamento não concluído'
                  : 'Aguardando o pagamento'}
        </h1>
        <p className="text-sm text-muted max-w-sm leading-relaxed">
          {pago
            ? p.entrega === 'retirada'
              ? 'Pagamento confirmado! Avisamos pelo WhatsApp quando sua peça estiver pronta para retirar.'
              : 'Pagamento confirmado! Já vamos separar suas peças e avisamos pelo WhatsApp quando forem enviadas.'
            : recusado
              ? 'O Mercado Pago não aprovou o pagamento. Você pode tentar de novo com outro cartão ou pelo Pix.'
              : aguardando
                ? 'Se você pagou com Pix ou boleto, a confirmação aparece aqui sozinha assim que o pagamento cair.'
                : 'Se tiver alguma dúvida, fale com a gente pelo WhatsApp.'}
        </p>
      </div>

      <div className="mt-8 bg-cream p-5 flex flex-col gap-3">
        {p.itens.map((i, k) => (
          <div key={k} className="flex gap-3 items-center">
            {i.foto_url && <img src={i.foto_url} alt="" className="w-12 h-16 object-cover shrink-0" />}
            <div className="flex-1 min-w-0 text-xs">
              <span className="block truncate text-sm">{i.nome}</span>
              <span className="text-muted">
                {i.cor} · {i.tamanho} · {i.quantidade}x
              </span>
            </div>
            <span className="text-sm">{dinheiro(i.preco_unit * i.quantidade)}</span>
          </div>
        ))}
        <div className="border-t border-[#DDD3C3] pt-3 flex flex-col gap-1.5 text-sm">
          {Number(p.desconto) > 0 && (
            <div className="flex justify-between text-[#2F6B3A]">
              <span>Cupom {p.cupom_codigo}</span>
              <span>−{dinheiro(Number(p.desconto))}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span>Frete</span>
            <span>{Number(p.frete) ? dinheiro(Number(p.frete)) : p.entrega === 'retirada' ? 'Retirada na loja' : 'Grátis'}</span>
          </div>
          <div className="flex justify-between text-base">
            <span>Total</span>
            <strong className="font-medium">{dinheiro(Number(p.total))}</strong>
          </div>
          {p.forma_pagamento && <span className="text-xs text-muted">{p.forma_pagamento}</span>}
        </div>
      </div>

      <div className="mt-6 flex flex-col gap-3">
        {(recusado || voltouSemPagar) && aguardando && (
          <Link to="/finalizar" className="min-h-[52px] bg-ink text-white text-xs tracking-[0.16em] uppercase inline-flex items-center justify-center">
            Tentar pagar de novo
          </Link>
        )}
        <a
          href={linkWhats(msgWhats, config.whatsapp)}
          target="_blank"
          rel="noreferrer"
          className="min-h-[52px] border border-ink text-xs tracking-[0.16em] uppercase inline-flex items-center justify-center"
        >
          Falar no WhatsApp
        </a>
        <Link to="/" className="text-xs underline text-center min-h-[40px] inline-flex items-center justify-center">
          Continuar comprando
        </Link>
      </div>
    </section>
  )
}
