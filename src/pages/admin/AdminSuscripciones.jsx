import { useState, useEffect } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../store'
import Paginador from '../../components/Paginador'
import {
  Repeat, Search, RefreshCw, CheckCircle, XCircle,
  Calendar, Mail, Phone, User, Send, Copy, X
} from 'lucide-react'
import toast from 'react-hot-toast'

function formatearFecha(valor) {
  if (!valor) return 'N/A'
  const str = String(valor).trim()
  const soloFecha = str.split('T')[0]
  if (/^\d{4}-\d{2}-\d{2}$/.test(soloFecha)) {
    const [anio, mes, dia] = soloFecha.split('-')
    return `${dia}/${mes}/${anio}`
  }
  const d = new Date(str)
  if (isNaN(d.getTime())) return str
  const dia = String(d.getDate()).padStart(2, '0')
  const mes = String(d.getMonth() + 1).padStart(2, '0')
  const anio = d.getFullYear()
  return `${dia}/${mes}/${anio}`
}

function normalizarTexto(texto = '') {
  return String(texto)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

export default function AdminSuscripciones() {
  const { perfil } = useAuth()

  const [suscripciones, setSuscripciones] = useState([])
  const [cargando, setCargando]           = useState(true)
  const [pestanaEstado, setPestanaEstado] = useState('activas') // 'activas' | 'vencidas'
  const [busqueda, setBusqueda]           = useState('')

  // Rango automático desde la primera suscripción hasta la última
  const [desde, setDesde]                 = useState('')
  const [hasta, setHasta]                 = useState('')
  const [rangoInicializado, setRangoInicializado] = useState(false)

  const [paginaActual, setPaginaActual]     = useState(1)
  const [itemsPorPagina, setItemsPorPagina] = useState(50)

  // Modal de Renovación (genera una nueva venta aparte)
  const [modalRenovar, setModalRenovar]   = useState(null)
  const [mesesRenovar, setMesesRenovar]   = useState(3)
  const [precioRenovar, setPrecioRenovar] = useState('3.00')
  const [renovando, setRenovando]         = useState(false)

  useEffect(() => {
    cargarSuscripciones()
  }, [])

  async function cargarSuscripciones(forzarRango = false) {
    setCargando(true)
    const { data, error } = await supabase
      .from('venta_items')
      .select('*, ventas(id, created_at, total, tienda, notas)')
      .order('created_at', { ascending: false })

    if (error) {
      toast.error('Error al cargar suscripciones: ' + error.message)
      setCargando(false)
      return
    }

    const lista = (data || []).filter(item => item.ventas?.tienda !== 'richard')
    setSuscripciones(lista)

    if ((!rangoInicializado || forzarRango) && lista.length > 0) {
      const fechas = lista
        .map(item => (item.ventas?.created_at || item.created_at || '').split('T')[0])
        .filter(Boolean)
        .sort()

      if (fechas.length > 0) {
        setDesde(fechas[0])
        setHasta(fechas[fechas.length - 1])
        setRangoInicializado(true)
      }
    }

    setCargando(false)
  }

  function calcularDiasRestantes(fechaVenc) {
    if (!fechaVenc) return 999
    const hoy = new Date(); hoy.setHours(0, 0, 0, 0)
    const venc = new Date(fechaVenc + 'T00:00:00')
    return Math.ceil((venc - hoy) / 86400000)
  }

  function esSuscripcionActiva(item) {
    if (item.estado_suscripcion === 'desactivado' || item.estado_suscripcion === 'vencido') {
      return false
    }
    if (item.fecha_vencimiento) {
      const dias = calcularDiasRestantes(item.fecha_vencimiento)
      if (dias < 0) return false
    }
    return true
  }

  async function cambiarEstadoManual(item, nuevoEstado) {
    const { error } = await supabase
      .from('venta_items')
      .update({ estado_suscripcion: nuevoEstado })
      .eq('id', item.id)

    if (error) return toast.error('No se pudo actualizar el estado')
    toast.success(nuevoEstado === 'desactivado' ? 'Suscripción desactivada' : 'Suscripción activada')
    cargarSuscripciones(false)
  }

  function abrirModalRenovar(item) {
    setModalRenovar(item)
    setMesesRenovar(Number(item.duracion_meses) || 3)
    setPrecioRenovar(Number(item.subtotal || item.precio_unitario || 3).toFixed(2))
  }

  // Renueva la suscripción Y crea una nueva venta independiente en el historial de ventas
  async function confirmarRenovacionYCrearVenta(e) {
    e.preventDefault()
    if (!modalRenovar) return
    const mesesNum = Math.max(1, Number(mesesRenovar) || 1)
    const precioNum = Math.max(0, parseFloat(precioRenovar) || 0)

    setRenovando(true)
    try {
      const baseActual = modalRenovar.fecha_vencimiento
        ? new Date(modalRenovar.fecha_vencimiento + 'T12:00:00')
        : new Date()
      const fechaBase = baseActual < new Date() ? new Date() : baseActual
      fechaBase.setMonth(fechaBase.getMonth() + mesesNum)
      const nuevaFechaVenc = fechaBase.toISOString().split('T')[0]

      // 1. Crea una nueva venta independiente para que no se alteren ventas pasadas
      const { data: nuevaVenta, error: errVenta } = await supabase
        .from('ventas')
        .insert({
          vendedor_id: perfil?.id || null,
          tipo: 'fisica',
          tienda: 'miller',
          total: precioNum,
          estado: 'completada',
          nombre_cliente: modalRenovar.cliente_nombre || 'Cliente',
          telefono_cliente: modalRenovar.cliente_whatsapp || null,
          notas: `Renovación (${mesesNum}m)${modalRenovar.cliente_correo ? ` | ${modalRenovar.cliente_correo}` : ''}`
        })
        .select()
        .single()
      if (errVenta) throw errVenta

      // 2. Inserta el nuevo ítem de venta vinculado a esa nueva venta
      const { error: errItemNuevo } = await supabase
        .from('venta_items')
        .insert({
          venta_id: nuevaVenta.id,
          producto_id: modalRenovar.producto_id || null,
          nombre_producto: modalRenovar.nombre_producto,
          precio_unitario: precioNum,
          cantidad: 1,
          subtotal: precioNum,
          cliente_usuario_id: modalRenovar.cliente_usuario_id || null,
          cliente_nombre: modalRenovar.cliente_nombre || 'Cliente',
          cliente_whatsapp: modalRenovar.cliente_whatsapp || '',
          cliente_correo: modalRenovar.cliente_correo || '',
          plataforma_venta: modalRenovar.plataforma_venta || 'WhatsApp',
          duracion_meses: mesesNum,
          fecha_vencimiento: nuevaFechaVenc,
          compra_madre_id: modalRenovar.compra_madre_id || null,
          estado_suscripcion: 'activo'
        })
      if (errItemNuevo) throw errItemNuevo

      // 3. Actualiza la suscripción existente para extender su vencimiento y marcarla como activa
      const { error: errUpdate } = await supabase
        .from('venta_items')
        .update({
          fecha_vencimiento: nuevaFechaVenc,
          duracion_meses: Number(modalRenovar.duracion_meses || 0) + mesesNum,
          estado_suscripcion: 'activo'
        })
        .eq('id', modalRenovar.id)
      if (errUpdate) throw errUpdate

      toast.success(`¡Renovado hasta ${formatearFecha(nuevaFechaVenc)} y registrado como nueva venta! 🚀`)
      setModalRenovar(null)
      cargarSuscripciones(false)
    } catch (err) {
      toast.error('Error al renovar: ' + err.message)
    }
    setRenovando(false)
  }

  function generarMensajeRecordatorio(item) {
    const dias = calcularDiasRestantes(item.fecha_vencimiento)
    const venceFmt = formatearFecha(item.fecha_vencimiento)
    const estadoTxt = dias < 0
      ? `venció el *${venceFmt}*`
      : `vence el *${venceFmt}* (en ${dias} días)`
    return `¡Hola *${item.cliente_nombre || 'estimado(a)'}*! 👋 Te escribimos de *SuscriTech Global* para avisarte que tu suscripción de *${item.nombre_producto}*${item.cliente_correo ? ` (${item.cliente_correo})` : ''} ${estadoTxt}. ¿Deseas renovarla para continuar sin interrupciones? 🚀`
  }

  const activasLista = suscripciones.filter(esSuscripcionActiva)
  const vencidasLista = suscripciones.filter(item => !esSuscripcionActiva(item))

  const basePestana = pestanaEstado === 'activas' ? activasLista : vencidasLista

  const filtradas = basePestana.filter(item => {
    const fechaItem = (item.ventas?.created_at || item.created_at || '').split('T')[0]
    if (desde && fechaItem && fechaItem < desde) return false
    if (hasta && fechaItem && fechaItem > hasta) return false

    const q = normalizarTexto(busqueda)
    if (!q) return true
    return (
      normalizarTexto(item.nombre_producto).includes(q) ||
      normalizarTexto(item.cliente_nombre).includes(q) ||
      normalizarTexto(item.cliente_correo).includes(q) ||
      normalizarTexto(item.cliente_whatsapp).includes(q)
    )
  })

  const limiteValido = Math.max(1, Number(itemsPorPagina) || 50)
  const paginadas = filtradas.slice((paginaActual - 1) * limiteValido, paginaActual * limiteValido)

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h1 style={{ fontFamily: 'var(--fuente-display)', fontSize: 24, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Repeat size={24} color="#06b6d4" /> Suscripciones<span style={{ color: '#7c3aed' }}>.</span>
          </h1>
          <p style={{ fontSize: 12.5, color: 'var(--texto-suave)', marginTop: 2 }}>
            Control de suscripciones activas y vencidas/desactivadas. Renovar genera una venta nueva sin alterar el historial.
          </p>
        </div>
      </div>

      {/* Pestañas: Activas vs Vencidas / Desactivadas */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 18 }}>
        <button
          type="button"
          onClick={() => { setPestanaEstado('activas'); setPaginaActual(1) }}
          className="card"
          style={{
            padding: '14px 16px', cursor: 'pointer', textAlign: 'left',
            border: pestanaEstado === 'activas' ? '2px solid #10b981' : '1px solid var(--borde)',
            background: pestanaEstado === 'activas' ? 'rgba(16, 185, 129, 0.12)' : 'var(--blanco)'
          }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontWeight: 700, fontSize: 14, color: pestanaEstado === 'activas' ? '#34d399' : 'var(--texto)' }}>
              ✅ Suscripciones Activas
            </span>
            <span className="badge badge-verde">{activasLista.length}</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => { setPestanaEstado('vencidas'); setPaginaActual(1) }}
          className="card"
          style={{
            padding: '14px 16px', cursor: 'pointer', textAlign: 'left',
            border: pestanaEstado === 'vencidas' ? '2px solid #ef4444' : '1px solid var(--borde)',
            background: pestanaEstado === 'vencidas' ? 'rgba(239, 68, 68, 0.12)' : 'var(--blanco)'
          }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontWeight: 700, fontSize: 14, color: pestanaEstado === 'vencidas' ? '#f87171' : 'var(--texto)' }}>
              ⏳ Vencidas / Desactivadas
            </span>
            <span className="badge badge-rojo">{vencidasLista.length}</span>
          </div>
        </button>
      </div>

      {/* Buscador y rango de fechas (automático desde la primera hasta la última suscripción) */}
      <div className="card" style={{ padding: '16px 20px', marginBottom: 18, display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ position: 'relative', flex: '1 1 220px' }}>
          <Search size={15} style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: 'var(--texto-suave)' }} />
          <input
            value={busqueda}
            onChange={e => { setBusqueda(e.target.value); setPaginaActual(1) }}
            placeholder="Buscar por cliente, correo, WhatsApp o servicio..."
            style={{ paddingLeft: 34, fontSize: 13 }}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Calendar size={15} color="#06b6d4" />
          <span style={{ fontSize: 12, color: 'var(--texto-suave)' }}>Desde</span>
          <input type="date" value={desde} onChange={e => { setDesde(e.target.value); setPaginaActual(1) }} style={{ width: 'auto', padding: '6px 10px', fontSize: 12 }} />
          <span style={{ fontSize: 12, color: 'var(--texto-suave)' }}>Hasta</span>
          <input type="date" value={hasta} onChange={e => { setHasta(e.target.value); setPaginaActual(1) }} style={{ width: 'auto', padding: '6px 10px', fontSize: 12 }} />
          <button
            type="button"
            onClick={() => cargarSuscripciones(true)}
            className="btn-ghost"
            style={{ fontSize: 11.5, padding: '6px 10px' }}>
            Todo el rango
          </button>
        </div>
      </div>

      {cargando ? (
        <div className="spinner" />
      ) : filtradas.length === 0 ? (
        <div className="card" style={{ padding: '36px 20px', textAlign: 'center', color: 'var(--texto-suave)' }}>
          No hay suscripciones en esta pestaña para el rango seleccionado.
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {paginadas.map(item => {
              const dias = calcularDiasRestantes(item.fecha_vencimiento)
              const activa = esSuscripcionActiva(item)

              return (
                <div
                  key={item.id}
                  className="card"
                  style={{
                    padding: '14px 18px',
                    borderLeft: `4px solid ${activa ? '#10b981' : '#ef4444'}`,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 12,
                    flexWrap: 'wrap'
                  }}>
                  <div style={{ flex: 1, minWidth: 220 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: 15, color: 'var(--texto)' }}>{item.nombre_producto}</strong>
                      <span className={`badge ${activa ? 'badge-verde' : 'badge-rojo'}`}>
                        {item.estado_suscripcion === 'desactivado'
                          ? 'Desactivada'
                          : dias < 0
                          ? `Vencida hace ${Math.abs(dias)}d`
                          : `${dias} días restantes`}
                      </span>
                    </div>

                    <p style={{ fontSize: 12.5, color: 'var(--texto)', marginTop: 5 }}>
                      <User size={12} style={{ display: 'inline', marginRight: 4 }} />
                      <b>{item.cliente_nombre || 'Cliente'}</b>
                      {item.cliente_correo && (
                        <> · <Mail size={12} style={{ display: 'inline', marginRight: 3 }} /> <span style={{ color: '#38bdf8' }}>{item.cliente_correo}</span></>
                      )}
                      {item.cliente_whatsapp && (
                        <> · <Phone size={12} style={{ display: 'inline', marginRight: 3 }} /> {item.cliente_whatsapp}</>
                      )}
                    </p>

                    <p style={{ fontSize: 11.5, color: 'var(--texto-suave)', marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>
                      📅 Inicio: <b>{formatearFecha(item.ventas?.created_at || item.created_at)}</b>
                      {' · '}⏳ Vence: <b style={{ color: activa ? '#34d399' : '#f87171' }}>{formatearFecha(item.fecha_vencimiento)}</b>
                      {' · '}Plan: <b>{item.duracion_meses || 1} {Number(item.duracion_meses || 1) === 1 ? 'mes' : 'meses'}</b>
                    </p>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => abrirModalRenovar(item)}
                      className="btn-primary"
                      style={{ fontSize: 12, padding: '8px 14px' }}>
                      <RefreshCw size={14} /> Renovar
                    </button>

                    {activa ? (
                      <button
                        type="button"
                        onClick={() => cambiarEstadoManual(item, 'desactivado')}
                        className="btn-danger"
                        style={{ fontSize: 11.5, padding: '8px 12px' }}>
                        <XCircle size={14} /> Desactivar
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => cambiarEstadoManual(item, 'activo')}
                        className="btn-ghost"
                        style={{ fontSize: 11.5, padding: '8px 12px', color: '#34d399', borderColor: 'rgba(16,185,129,0.35)' }}>
                        <CheckCircle size={14} /> Activar
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>

          <Paginador
            totalItems={filtradas.length}
            itemsPorPagina={itemsPorPagina}
            setItemsPorPagina={setItemsPorPagina}
            paginaActual={paginaActual}
            setPaginaActual={setPaginaActual}
            esMiller={true}
          />
        </>
      )}

      {/* Modal de Renovación (Genera una nueva venta independiente) */}
      {modalRenovar && (
        <div
          onClick={() => setModalRenovar(null)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.72)', zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div
            onClick={e => e.stopPropagation()}
            className="card"
            style={{ width: '100%', maxWidth: 480, padding: 24, borderTop: '4px solid #06b6d4' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h3 style={{ fontFamily: 'var(--fuente-display)', fontSize: 18, fontWeight: 800, color: '#06b6d4' }}>
                Renovar Suscripción (Nueva Venta)
              </h3>
              <button onClick={() => setModalRenovar(null)} style={{ background: 'none', border: 'none', color: 'var(--texto-suave)', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>

            <p style={{ fontSize: 12.5, color: 'var(--texto-suave)', marginBottom: 14 }}>
              Cliente: <b style={{ color: 'var(--texto)' }}>{modalRenovar.cliente_nombre || 'Cliente'}</b> · Servicio: <b style={{ color: '#06b6d4' }}>{modalRenovar.nombre_producto}</b>
            </p>

            <form onSubmit={confirmarRenovacionYCrearVenta} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Meses a renovar</label>
                  <select
                    value={mesesRenovar}
                    onChange={e => {
                      const m = Number(e.target.value)
                      setMesesRenovar(m)
                      if (m === 1) setPrecioRenovar('2.00')
                      else if (m === 3) setPrecioRenovar('3.00')
                      else if (m === 6) setPrecioRenovar('5.00')
                      else if (m === 12) setPrecioRenovar('8.00')
                    }}
                    style={{ fontSize: 13 }}>
                    <option value={1}>1 Mes</option>
                    <option value={3}>3 Meses</option>
                    <option value={6}>6 Meses</option>
                    <option value={12}>12 Meses</option>
                  </select>
                </div>

                <div>
                  <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Monto de esta venta (S/)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={precioRenovar}
                    onChange={e => setPrecioRenovar(e.target.value)}
                    style={{ fontWeight: 700, color: '#06b6d4' }}
                  />
                </div>
              </div>

              {/* Mensaje listo para avisar al cliente por WhatsApp */}
              <div style={{ marginTop: 4 }}>
                <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--texto-suave)', display: 'block', marginBottom: 4 }}>
                  Mensaje de aviso para WhatsApp:
                </label>
                <textarea
                  readOnly
                  rows={4}
                  value={generarMensajeRecordatorio(modalRenovar)}
                  style={{ fontSize: 11.5, background: 'var(--fondo)' }}
                />
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  <button
                    type="button"
                    onClick={() => { navigator.clipboard.writeText(generarMensajeRecordatorio(modalRenovar)); toast.success('Mensaje copiado 📋') }}
                    className="btn-ghost"
                    style={{ flex: 1, justifyContent: 'center', fontSize: 11.5, padding: '7px' }}>
                    <Copy size={13} /> Copiar mensaje
                  </button>
                  {modalRenovar.cliente_whatsapp && (
                    <a
                      href={`https://wa.me/51${modalRenovar.cliente_whatsapp.replace(/\D/g, '')}?text=${encodeURIComponent(generarMensajeRecordatorio(modalRenovar))}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-ghost"
                      style={{ flex: 1, justifyContent: 'center', fontSize: 11.5, padding: '7px', background: '#10b981', color: '#fff', border: 'none' }}>
                      <Send size={13} /> Enviar WhatsApp
                    </a>
                  )}
                </div>
              </div>

              <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
                <button type="button" onClick={() => setModalRenovar(null)} className="btn-ghost" style={{ flex: 1, justifyContent: 'center' }}>
                  Cancelar
                </button>
                <button type="submit" disabled={renovando} className="btn-primary" style={{ flex: 1, justifyContent: 'center' }}>
                  <CheckCircle size={15} /> {renovando ? 'Guardando...' : 'Confirmar Renovación y Venta'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
