import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { buscarConfig, CONFIG_PADRAO, configInicial, type Config } from '../lib/config'

type Ctx = { config: Config; carregada: boolean; recarregar: () => Promise<void> }
const ConfigCtx = createContext<Ctx>({ config: CONFIG_PADRAO, carregada: false, recarregar: async () => {} })

export function ConfigProvider({ children }: { children: ReactNode }) {
  // a página inicial já vem com as configurações junto do HTML (ver functions/index.ts)
  const [config, setConfig] = useState<Config>(() => configInicial() ?? CONFIG_PADRAO)
  const [carregada, setCarregada] = useState(() => configInicial() !== null)
  async function recarregar() {
    setConfig(await buscarConfig())
    setCarregada(true)
  }
  useEffect(() => {
    recarregar()
  }, [])
  return <ConfigCtx.Provider value={{ config, carregada, recarregar }}>{children}</ConfigCtx.Provider>
}

export const useConfig = () => useContext(ConfigCtx)
