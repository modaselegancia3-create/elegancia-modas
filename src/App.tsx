import { lazy, Suspense } from 'react'
import { Route, Routes, useLocation } from 'react-router-dom'
import Abertura from './components/Abertura'
import MenuInferior from './components/MenuInferior'
import Navegacao from './components/Navegacao'
import Rodape from './components/Rodape'
import Topo from './components/Topo'
import Categorias from './pages/Categorias'
import Conta from './pages/Conta'
import Inicio from './pages/Inicio'
import NaoEncontrado from './pages/NaoEncontrado'
import Produto from './pages/Produto'
import Sacola from './pages/Sacola'

// Painel e finalização carregam só quando abertos (a loja fica mais leve para a cliente)
const Admin = lazy(() => import('./AdminRotas'))
const Finalizar = lazy(() => import('./pages/Finalizar'))
const Pedido = lazy(() => import('./pages/Pedido'))
const Carregando = () => <div className="min-h-[60vh]" />

function Loja() {
  const { pathname } = useLocation()
  return (
    <>
      {pathname === '/' && <Abertura />}
      <Topo />
      <main className="min-h-[60vh]">
        <Routes>
          <Route path="/" element={<Inicio />} />
          <Route path="/categorias" element={<Categorias />} />
          <Route path="/produto/:slug" element={<Produto />} />
          <Route path="/sacola" element={<Sacola />} />
          <Route path="/finalizar" element={<Suspense fallback={<Carregando />}><Finalizar /></Suspense>} />
          <Route path="/pedido/:id" element={<Suspense fallback={<Carregando />}><Pedido /></Suspense>} />
          <Route path="/conta" element={<Conta />} />
          <Route path="*" element={<NaoEncontrado />} />
        </Routes>
      </main>
      <Rodape />
      <MenuInferior />
    </>
  )
}

export default function App() {
  return (
    <>
      <Navegacao />
      <Routes>
        <Route
          path="/admin/*"
          element={
            <Suspense fallback={<div className="min-h-screen bg-[#FAF8F5]" />}>
              <Admin />
            </Suspense>
          }
        />
        <Route path="/*" element={<Loja />} />
      </Routes>
    </>
  )
}
