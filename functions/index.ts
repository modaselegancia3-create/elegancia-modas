// Página inicial: já entrega junto com o HTML as configurações e os banners da loja,
// e pede ao navegador para baixar a foto da capa de imediato (a capa aparece bem mais rápido).
import { dadosScript, injetar, obterDados, preloadCapa, type Ctx } from '../funcoes-comum/inicial'

export const onRequestGet = async ({ env, next, waitUntil }: Ctx): Promise<Response> => {
  const resp = await next()
  if (!(resp.headers.get('content-type') ?? '').includes('text/html')) return resp
  try {
    const dados = await obterDados(env, waitUntil)
    if (!dados) return resp
    return injetar(resp, preloadCapa(dados) + dadosScript(dados))
  } catch (e) {
    console.error('inicial', e)
    return resp
  }
}
