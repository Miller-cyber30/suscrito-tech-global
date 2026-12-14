import { Component, useEffect } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { Toaster } from 'react-hot-toast'
import { supabase } from './lib/supabase'
import { useAuth } from './store'

import Inicio from './pages/Inicio'
import Categoria from './pages/Categoria'
import Carrito from './pages/Carrito'
import Login from './pages/Login'
import MiCuenta from './pages/MiCuenta'
import Musica from './pages/Musica'
import ReproductorGlobal from './components/ReproductorGlobal'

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

class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error: error || new Error('Error desconocido') }
  }

  render() {
    if (this.state.error) {
      const detalle =
        this.state.error?.message ||
        this.state.error?.stack ||
        String(this.state.error)

      return (
        <div
          style={{
            minHeight: '100vh',
            background: '#070a12',
            color: '#f8fafc',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 24,
            fontFamily: 'sans-serif'
          }}
        >
          <div
            style={{
              maxWidth: 560,
              width: '100%',
              background: '#0f1523',
              border: '1px solid #ef4444',
              borderRadius: 16,
              padding: 24
            }}
          >
            <h2 style={{ color: '#f87171', marginBottom: 10 }}>
              Error de renderizado en la aplicación
            </h2>
            <pre
              style={{
                fontSize: 12,
                color: '#cbd5e1',
                marginBottom: 16,
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
                background: '#070a12',
                padding: 12,
                borderRadius: 10,
                border: '1px solid #1e293b'
              }}
            >
              {detalle}
            </pre>
            <button
              type="button"
              onClick={() => {
                this.setState({ error: null })
                window.location.reload()
              }}
              style={{
                background: '#7c3aed',
                color: '#fff',
                border: 'none',
                borderRadius: 8,
                padding: '10px 16px',
                cursor: 'pointer',
                fontWeight: 700
              }}
            >
              Recargar página
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

function RutaProtegida({ children, rolRequerido }) {
  const { usuario, perfil, cargandoAuth } = useAuth()
  if (cargandoAuth) return <div className="spinner" />
  if (!usuario) return <Navigate to="/login" replace />
  if (rolRequerido && perfil && perfil.rol !== rolRequerido) return <Navigate to="/" replace />
  return children
}

export default function App() {
  const { setUsuario, setPerfil, setCargandoAuth, logout } = useAuth()

  useEffect(() => {
    let activo = true

    async function cargarPerfil(userId) {
      try {
        const { data } = await supabase.from('perfiles').select('*').eq('id', userId).single()
        if (activo && data) setPerfil(data)
      } catch (_) {}
    }

    supabase.auth
      .getSession()
      .then(async ({ data: { session } }) => {
        if (!activo) return
        if (session?.user) {
          setUsuario(session.user)
          await cargarPerfil(session.user.id)
        } else {
          setUsuario(null)
          setPerfil(null)
        }
        if (activo) setCargandoAuth(false)
      })
      .catch(() => {
        if (activo) setCargandoAuth(false)
      })

    const {
      data: { subscription }
    } = supabase.auth.onAuthStateChange(async (_event, session) => {
      if (!activo) return
      if (session?.user) {
        setUsuario(session.user)
        await cargarPerfil(session.user.id)
      } else {
        logout()
      }
      if (activo) setCargandoAuth(false)
    })

    return () => {
      activo = false
      subscription.unsubscribe()
    }
  }, [])

  return (
    <ErrorBoundary>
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
        <Route path="/musica" element={<Musica />} />

        <Route
          path="/admin"
          element={
            <RutaProtegida rolRequerido="admin">
              <AdminLayout />
            </RutaProtegida>
          }
        >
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

        <Route
          path="/vendedor"
          element={
            <RutaProtegida rolRequerido="vendedor">
              <VendedorLayout />
            </RutaProtegida>
          }
        >
          <Route index element={<VendedorVenta />} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <ReproductorGlobal />
    </ErrorBoundary>
  )
}
