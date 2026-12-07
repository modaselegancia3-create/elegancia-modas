import { useEffect, useState, type FormEvent } from 'react'
import { useConfig } from '../context/ConfigContext'
import { dinheiro } from '../lib/format'
import { cotarFrete, type OpcaoFrete } from '../lib/pedido'

export const CHAVE_CEP = 'elegancia-cep'
const mascara = (v: string) => v.replace(/\D/g, '').slice(0, 8).replace(/(\d{5})(\d)/, '$1-$2')

/** Calcula o frete pelo CEP dentro do site (página da peça e sacola). */
export default function CalcularFrete({ itens, subtotal }: { itens: { varianteId: string; quantidade: number }[]; subtotal: number }) {
  const { config } = useConfig()
  const [cep, setCep] = useState(() => {
    try {
      return mascara(localStorage.getItem(CHAVE_CEP) ?? '')
    } catch {
      return ''
    }
  })
  const [opcoes, setOpcoes] = useState<OpcaoFrete[] | null>(null)
  const [carregando, setCarregando] = useState(false)
  const [erro, setErro] = useState('')
  const chave = itens.map((i) => `${i.varianteId}:${i.quantidade}`).join(',')
  const gratis = !!config.frete_gratis_acima && subtotal >= Number(config.frete_gratis_acima)

  async function calcular(e?: FormEvent) {
    e?.preventDefault()
    const limpo = cep.replace(/\D/g, '')
    if (limpo.length !== 8) {
      setErro('Digite um CEP válido.')
      return
    }
    if (!itens.length) return
    try {
      localStorage.setItem(CHAVE_CEP, limpo)
    } catch {
      /* ok */
    }
    setErro('')
    setCarregando(true)
    try {
      const r = await cotarFrete(limpo, itens)
      if (r === null) {
        setOpcoes([])
        setErro(Number(config.frete_fixo) ? `Frete para todo o Brasil: ${dinheiro(Number(config.frete_fixo))}` : 'Frete grátis para todo o Brasil')
      } else setOpcoes(r)
    } catch (err) {
      setOpcoes(null)
      setErro(err instanceof Error ? err.message : 'Não foi possível calcular.')
    } finally {
      setCarregando(false)
    }
  }

  // se já tem CEP salvo, recalcula sozinho quando a peça/tamanho muda
  useEffect(() => {
    if (cep.replace(/\D/g, '').length === 8 && itens.length) calcular()
    else setOpcoes(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave])

  return (
    <div className="border border-line p-4 flex flex-col gap-3">
      <form onSubmit={calcular} className="flex flex-col gap-2">
        <label htmlFor="cep-frete" className="text-xs tracking-[0.14em] uppercase text-muted">
          Calcular frete
        </label>
        <div className="flex gap-2">
          <input
            id="cep-frete"
            inputMode="numeric"
            autoComplete="postal-code"
            placeholder="Seu CEP"
            value={cep}
            onChange={(e) => setCep(mascara(e.target.value))}
            className="flex-1 min-w-0 border border-[#CFCAC2] bg-white px-3 py-3 text-base outline-none focus:border-ink"
          />
          <button type="submit" disabled={carregando} className="shrink-0 min-h-[48px] px-5 bg-ink text-white text-xs tracking-[0.14em] uppercase disabled:bg-[#8F887E]">
            {carregando ? '…' : 'OK'}
          </button>
        </div>
        <a
          href="https://buscacepinter.correios.com.br/app/endereco/index.php"
          target="_blank"
          rel="noreferrer"
          className="text-[11px] underline text-muted self-start"
        >
          Não sei meu CEP
        </a>
      </form>

      {erro && <p className="text-sm text-[#4A453D]">{erro}</p>}

      {opcoes && opcoes.length > 0 && (
        <ul className="flex flex-col gap-2" aria-live="polite">
          {opcoes.map((o) => (
            <li key={o.id} className="flex items-center justify-between gap-3 text-sm">
              <span className="min-w-0">
                {o.nome}
                <span className="block text-xs text-muted">
                  Chega em até {o.prazo} {o.prazo === 1 ? 'dia útil' : 'dias úteis'}
                </span>
              </span>
              <strong className="font-medium shrink-0">{gratis ? 'Grátis' : dinheiro(o.preco)}</strong>
            </li>
          ))}
        </ul>
      )}

      {(config.retirada_ativa || (config.frete_gratis_acima && !gratis)) && (
        <div className="text-xs text-muted flex flex-col gap-1 border-t border-line pt-3">
          {config.retirada_ativa && <span>{config.retirada_texto || 'Retirar na loja'}: grátis</span>}
          {config.frete_gratis_acima && !gratis && <span>Frete grátis nas compras acima de {dinheiro(Number(config.frete_gratis_acima))}</span>}
        </div>
      )}
    </div>
  )
}
