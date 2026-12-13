import { useEffect } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Toaster } from 'react-hot-toast'
import { supabase } from './lib/supabase'
import { useAuth } from './store'

import Inicio from './pages/Inicio'
import Categoria from './pages/Categoria'
import Carrito from './pages/Carrito'
import Login from './pages/Login'
import MiCuenta from './pages/MiCuenta'

import AdminLayout from './pages/admin/AdminLayout'
import AdminDashboard from './pages/admin/AdminDashboard'
import AdminProductos from './pages/admin/AdminProductos'
import AdminCategorias from './pages/admin/AdminCategorias'
import AdminPedidos from './pages/admin/AdminPedidos'
import AdminVentas from './pages/admin/AdminVentas'
import AdminSuscripciones from './pages/admin/AdminSuscripciones'
import AdminCompras from './pages/admin/AdminCompras'
import AdminUsuarios from './pages/admin/AdminUsuarios'
import AdminAlmacen from './pages/admin/AdminAlmacen'
import AdminPrecios from './pages/admin/AdminPrecios'
import AdminInventario from './pages/admin/AdminInventario'
import AdminAnalisis from './pages/admin/AdminAnalisis'
import AdminCalculador from './pages/admin/AdminCalculador'
import AdminCompraDetalle from './pages/admin/AdminCompraDetalle'

import VendedorLayout from './pages/vendedor/VendedorLayout'
import VendedorVenta from './pages/vendedor/VendedorVenta'

function RutaProtegida({ children, rolRequerido }) {
  const { usuario, perfil } = useAuth()
  if (usuario === undefined) return <div className="spinner" />
  if (!usuario) return <Navigate to="/login" replace />
  if (rolRequerido && perfil?.rol !== rolRequerido) return <Navigate to="/" replace />
  return children
}

export default function App() {
  const { setUsuario, setPerfil, logout } = useAuth()

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user) {
        setUsuario(session.user)
        cargarPerfil(session.user.id)
      } else {
        setUsuario(null)
      }
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) {
        setUsuario(session.user)
        cargarPerfil(session.user.id)
      } else {
        logout()
        setUsuario(null)
      }
    })

    return () => subscription.unsubscribe()
  }, [])

  async function cargarPerfil(userId) {
    const { data } = await supabase.from('perfiles').select('*').eq('id', userId).single()
    if (data) setPerfil(data)
  }

  return (
    <BrowserRouter>
      <Toaster
        position="top-center"
        toastOptions={{
          style: {
            background: '#0f1523',
            color: '#f8fafc',
            border: '1px solid #1e293b',
            fontSize: '13px',
            borderRadius: '12px'
          }
        }}
      />
      <Routes>
        <Route path="/" element={<Inicio />} />
        <Route path="/categoria/:id" element={<Categoria />} />
        <Route path="/carrito" element={<Carrito />} />
        <Route path="/login" element={<Login />} />
        <Route path="/mi-cuenta" element={<MiCuenta />} />

        <Route path="/admin" element={
          <RutaProtegida rolRequerido="admin">
            <AdminLayout />
          </RutaProtegida>
        }>
          <Route index element={<AdminDashboard />} />
          <Route path="productos" element={<AdminProductos />} />
          <Route path="categorias" element={<AdminCategorias />} />
          <Route path="almacen" element={<AdminAlmacen />} />
          <Route path="pedidos" element={<AdminPedidos />} />
          <Route path="ventas" element={<AdminVentas />} />
          <Route path="suscripciones" element={<AdminSuscripciones />} />
          <Route path="compras" element={<AdminCompras />} />
          <Route path="compras/:id" element={<AdminCompraDetalle />} />
          <Route path="precios" element={<AdminPrecios />} />
          <Route path="inventario" element={<AdminInventario />} />
          <Route path="analisis" element={<AdminAnalisis />} />
          <Route path="calculador" element={<AdminCalculador />} />
          <Route path="usuarios" element={<AdminUsuarios />} />
        </Route>

        <Route path="/vendedor" element={
          <RutaProtegida rolRequerido="vendedor">
            <VendedorLayout />
          </RutaProtegida>
        }>
          <Route index element={<VendedorVenta />} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  )
}
