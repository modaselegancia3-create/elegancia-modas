import { Route, Routes } from 'react-router-dom'
import LayoutAdmin from './components/admin/LayoutAdmin'
import Aparencia from './pages/admin/Aparencia'
import CategoriasAdmin from './pages/admin/Categorias'
import Cupons from './pages/admin/Cupons'
import Login from './pages/admin/Login'
import PecaEditar from './pages/admin/PecaEditar'
import Pecas from './pages/admin/Pecas'
import Pedidos from './pages/admin/Pedidos'

/** Rotas do painel (/admin/...). Ficam num arquivo separado para não pesar na loja. */
export default function AdminRotas() {
  return (
    <Routes>
      <Route path="login" element={<Login />} />
      <Route element={<LayoutAdmin />}>
        <Route index element={<Pecas />} />
        <Route path="pedidos" element={<Pedidos />} />
        <Route path="cupons" element={<Cupons />} />
        <Route path="peca/nova" element={<PecaEditar key="nova" />} />
        <Route path="peca/:id" element={<PecaEditar />} />
        <Route path="aparencia" element={<Aparencia />} />
        <Route path="categorias" element={<CategoriasAdmin />} />
      </Route>
    </Routes>
  )
}
