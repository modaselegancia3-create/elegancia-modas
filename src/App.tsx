import { Route, Routes } from 'react-router-dom'
import Abertura from './components/Abertura'
import LayoutAdmin from './components/admin/LayoutAdmin'
import MenuInferior from './components/MenuInferior'
import Navegacao from './components/Navegacao'
import Rodape from './components/Rodape'
import Topo from './components/Topo'
import Aparencia from './pages/admin/Aparencia'
import CategoriasAdmin from './pages/admin/Categorias'
import Login from './pages/admin/Login'
import PecaEditar from './pages/admin/PecaEditar'
import Pecas from './pages/admin/Pecas'
import Categorias from './pages/Categorias'
import Conta from './pages/Conta'
import Inicio from './pages/Inicio'
import NaoEncontrado from './pages/NaoEncontrado'
import Produto from './pages/Produto'
import Sacola from './pages/Sacola'
import Finalizar from './pages/Finalizar'
import Pedido from './pages/Pedido'
import Pedidos from './pages/admin/Pedidos'
import Cupons from './pages/admin/Cupons'

function Loja() {
  return (
    <>
      <Abertura />
      <Topo />
      <main className="min-h-[60vh]">
        <Routes>
          <Route path="/" element={<Inicio />} />
          <Route path="/categorias" element={<Categorias />} />
          <Route path="/produto/:slug" element={<Produto />} />
          <Route path="/sacola" element={<Sacola />} />
          <Route path="/finalizar" element={<Finalizar />} />
          <Route path="/pedido/:id" element={<Pedido />} />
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
        <Route path="/admin/login" element={<Login />} />
        <Route path="/admin" element={<LayoutAdmin />}>
          <Route index element={<Pecas />} />
          <Route path="pedidos" element={<Pedidos />} />
          <Route path="cupons" element={<Cupons />} />
          <Route path="peca/nova" element={<PecaEditar key="nova" />} />
          <Route path="peca/:id" element={<PecaEditar />} />
          <Route path="aparencia" element={<Aparencia />} />
          <Route path="categorias" element={<CategoriasAdmin />} />
        </Route>
        <Route path="/*" element={<Loja />} />
      </Routes>
    </>
  )
}
