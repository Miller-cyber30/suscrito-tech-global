import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Music,
  ArrowLeft,
  Play,
  Pause,
  Download,
  WifiOff,
  Upload,
  Lock,
  Search,
  Trash2,
  X,
  CheckCircle2,
  Youtube,
  FolderUp,
  FileAudio
} from 'lucide-react'
import toast from 'react-hot-toast'
import { supabase } from '../lib/supabase'
import { useAuth } from '../store'
import { LIMITE_GRATIS_CANCIONES, useMusica } from '../store/musica'
import {
  guardarCancionOffline,
  obtenerCancionesOffline,
  eliminarCancionOffline
} from '../lib/musicaOffline'

const API_MUSICA_URL = import.meta.env.VITE_API_MUSICA_URL || 'http://localhost:8000'
const FORMATOS_AUDIO = /\.(mp3|m4a|ogg|wav|webm|aac|flac)$/i

function parsearNombreArchivo(nombreArchivo = '', generoPorDefecto = 'Cumbia') {
  const sinExtension = String(nombreArchivo)
    .replace(/\.[^/.]+$/, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  let artistaDetectado = ''
  let tituloDetectado = sinExtension

  const partes = sinExtension.split(/\s+[-–—]\s+/)
  if (partes.length >= 2) {
    artistaDetectado = partes[0].trim()
    tituloDetectado = partes.slice(1).join(' - ').trim()
  }

  return {
    titulo: tituloDetectado || 'Sin título',
    artista: artistaDetectado || 'Artista independiente',
    genero: generoPorDefecto || 'General'
  }
}

function extraerRutaStorageDesdeUrl(url = '') {
  try {
    const u = new URL(url)
    const marcador = '/object/public/musica/'
    const idx = u.pathname.indexOf(marcador)
    if (idx === -1) return null
    return decodeURIComponent(u.pathname.slice(idx + marcador.length))
  } catch (_) {
    return null
  }
}

export default function Musica() {
  const { usuario } = useAuth()
  const {
    cancionActual,
    reproduciendo,
    escuchadasGratisIds,
    mostrarModalLogin,
    setMostrarModalLogin,
    reproducirCancion,
    togglePlay
  } = useMusica()

  const [canciones, setCanciones] = useState([])
  const [offlineLista, setOfflineLista] = useState([])
  const [cargando, setCargando] = useState(true)
  const [pestana, setPestana] = useState('catalogo') // 'catalogo' | 'offline' | 'youtube'
  const [busqueda, setBusqueda] = useState('')
  const [guardandoId, setGuardandoId] = useState(null)
  const [eliminandoId, setEliminandoId] = useState(null)
  const [online, setOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  )

  // Búsqueda en tiempo real vía miniservidor
  const [queryYt, setQueryYt] = useState('')
  const [resultadosYt, setResultadosYt] = useState([])
  const [buscandoYt, setBuscandoYt] = useState(false)
  const [descargandoId, setDescargandoId] = useState(null)

  // Modal subir canción (uno o carpeta completa)
  const [modalSubir, setModalSubir] = useState(false)
  const [modoSubida, setModoSubida] = useState('carpeta') // 'carpeta' | 'archivo'
  const [titulo, setTitulo] = useState('')
  const [artista, setArtista] = useState('')
  const [genero, setGenero] = useState('Cumbia')
  const [archivoAudio, setArchivoAudio] = useState(null)
  const [archivosCarpeta, setArchivosCarpeta] = useState([])
  const [archivoPortada, setArchivoPortada] = useState(null)
  const [subiendo, setSubiendo] = useState(false)
  const [progresoSubida, setProgresoSubida] = useState('')

  useEffect(() => {
    const onOnline = () => setOnline(true)
    const onOffline = () => {
      setOnline(false)
      setPestana('offline')
    }
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }, [])

  useEffect(() => {
    cargarTodo()
    if (!navigator.onLine) {
      setPestana('offline')
    }
  }, [])

  async function cargarTodo() {
    setCargando(true)
    try {
      const locales = await obtenerCancionesOffline()
      setOfflineLista(locales)

      if (navigator.onLine) {
        const { data, error } = await supabase
          .from('canciones')
          .select('*')
          .eq('activo', true)
          .order('created_at', { ascending: false })

        if (!error && Array.isArray(data)) {
          setCanciones(data)
        }
      }
    } catch (err) {
      console.error('Error cargando música:', err)
    } finally {
      setCargando(false)
    }
  }

  const idsOfflineSet = new Set(offlineLista.map((c) => c.id))

  function handleClickReproducir(cancion, esOffline = false) {
    if (
      cancionActual?.id === cancion.id &&
      Boolean(cancionActual?.esOffline) === esOffline
    ) {
      togglePlay()
      return
    }

    const origenCola =
      pestana === 'offline' || esOffline
        ? offlineLista.map((item) => ({ ...item, esOffline: true }))
        : pestana === 'youtube'
        ? resultadosYt.map((item) => ({ ...item, esOffline: false }))
        : canciones.map((item) => ({ ...item, esOffline: false }))

    const permitida = reproducirCancion(
      { ...cancion, esOffline },
      {
        usuarioLogueado: Boolean(usuario),
        esOffline,
        nuevaCola: origenCola
      }
    )

    if (!permitida) {
      toast(
        'Alcanzaste el límite de 5 canciones gratis. Crea una cuenta para escuchar todo.',
        { icon: '🔒' }
      )
    }
  }

  async function handleBuscarYoutube(e) {
    e.preventDefault()
    if (!queryYt.trim()) return

    setBuscandoYt(true)
    try {
      const base = API_MUSICA_URL.replace(/\/$/, '')
      const resp = await fetch(`${base}/api/buscar?q=${encodeURIComponent(queryYt.trim())}`)
      if (!resp.ok) throw new Error('No se pudo conectar con el miniservidor')
      const data = await resp.json()
      const items = Array.isArray(data?.resultados) ? data.resultados : []
      setResultadosYt(
        items.map((r) => ({
          id: r.id,
          titulo: r.titulo || 'Sin título',
          artista: r.canal || r.artista || 'YouTube',
          genero: 'YouTube',
          portada_url: r.thumbnail || null,
          audio_url: `${base}/api/stream?id=${encodeURIComponent(r.id)}`,
          descargar_url: `${base}/api/descargar-mp3?id=${encodeURIComponent(r.id)}`
        }))
      )
    } catch (err) {
      toast.error('Error en búsqueda: ' + (err?.message || 'Revisa si el miniservidor está encendido'))
    } finally {
      setBuscandoYt(false)
    }
  }

  async function handleDescargarMp3(item) {
    if (!item?.descargar_url) return
    setDescargandoId(item.id)
    try {
      const resp = await fetch(item.descargar_url)
      if (!resp.ok) throw new Error('Error al convertir a MP3')
      const blob = await resp.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${item.artista ? `${item.artista} - ` : ''}${item.titulo}.mp3`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
      toast.success('MP3 descargado')
    } catch (err) {
      toast.error('No se pudo descargar MP3: ' + (err?.message || 'Error'))
    } finally {
      setDescargandoId(null)
    }
  }

  async function handleGuardarOffline(cancion) {
    setGuardandoId(cancion.id)
    try {
      await guardarCancionOffline(cancion)
      const actualizadas = await obtenerCancionesOffline()
      setOfflineLista(actualizadas)
      toast.success(`"${cancion.titulo}" guardada para escuchar sin internet aquí mismo`)
    } catch (err) {
      toast.error('No se pudo guardar sin internet: ' + (err?.message || 'Error'))
    } finally {
      setGuardandoId(null)
    }
  }

  async function handleQuitarOffline(id) {
    await eliminarCancionOffline(id)
    const actualizadas = await obtenerCancionesOffline()
    setOfflineLista(actualizadas)
    toast.success('Eliminada del modo sin internet')
  }

  async function handleEliminarCancionCatalogo(cancion) {
    if (!usuario) {
      setMostrarModalLogin(true)
      return
    }
    const confirmar = window.confirm(`¿Eliminar "${cancion.titulo}" de SuscriTech Música?`)
    if (!confirmar) return

    setEliminandoId(cancion.id)
    try {
      const rutaStorage = extraerRutaStorageDesdeUrl(cancion.audio_url)
      if (rutaStorage) {
        await supabase.storage.from('musica').remove([rutaStorage])
      }

      const { error } = await supabase.from('canciones').delete().eq('id', cancion.id)
      if (error) throw error

      if (idsOfflineSet.has(cancion.id)) {
        await eliminarCancionOffline(cancion.id)
      }

      toast.success(`"${cancion.titulo}" eliminada`)
      await cargarTodo()
    } catch (err) {
      toast.error('No se pudo eliminar: ' + (err?.message || 'Error'))
    } finally {
      setEliminandoId(null)
    }
  }

  function handleSeleccionarArchivo(e) {
    const file = e.target.files?.[0] || null
    setArchivoAudio(file)
    if (file) {
      const detectado = parsearNombreArchivo(file.name, genero)
      setTitulo(detectado.titulo)
      setArtista(detectado.artista)
    }
  }

  function handleSeleccionarCarpeta(e) {
    const files = Array.from(e.target.files || []).filter(
      (f) => FORMATOS_AUDIO.test(f.name) || String(f.type || '').startsWith('audio/')
    )
    setArchivosCarpeta(files)
  }

  async function subirUnArchivoAudio(file, meta) {
    const timestamp = Date.now() + Math.floor(Math.random() * 1000)
    const limpio = meta.titulo
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 35)

    const extAudio = file.name.split('.').pop() || 'mp3'
    const rutaAudio = `${usuario.id}/${timestamp}_${limpio}.${extAudio}`

    const { error: errAudio } = await supabase.storage
      .from('musica')
      .upload(rutaAudio, file, { upsert: false })
    if (errAudio) throw errAudio

    const { data: urlAudioData } = supabase.storage.from('musica').getPublicUrl(rutaAudio)

    let portada_url = null
    if (archivoPortada) {
      const extImg = archivoPortada.name.split('.').pop() || 'jpg'
      const rutaImg = `${usuario.id}/portadas/${timestamp}_${limpio}.${extImg}`
      const { error: errImg } = await supabase.storage
        .from('musica')
        .upload(rutaImg, archivoPortada, { upsert: false })
      if (!errImg) {
        const { data: urlImgData } = supabase.storage.from('musica').getPublicUrl(rutaImg)
        portada_url = urlImgData.publicUrl
      }
    }

    const { error: errInsert } = await supabase.from('canciones').insert({
      titulo: meta.titulo,
      artista: meta.artista,
      genero: meta.genero,
      portada_url,
      audio_url: urlAudioData.publicUrl,
      subido_por: usuario.id,
      activo: true
    })
    if (errInsert) throw errInsert
  }

  async function handleSubirCancion(e) {
    e.preventDefault()
    if (!usuario) {
      setMostrarModalLogin(true)
      return
    }

    const generoFinal = (genero || 'General').trim()

    if (modoSubida === 'carpeta') {
      if (!archivosCarpeta.length) {
        toast.error('Selecciona una carpeta con archivos de audio')
        return
      }
      setSubiendo(true)
      let exitos = 0
      try {
        for (let i = 0; i < archivosCarpeta.length; i++) {
          const f = archivosCarpeta[i]
          setProgresoSubida(`Subiendo ${i + 1} de ${archivosCarpeta.length}: ${f.name}`)
          const meta = parsearNombreArchivo(f.name, generoFinal)
          await subirUnArchivoAudio(f, meta)
          exitos += 1
        }
        toast.success(`¡${exitos} canciones subidas con género "${generoFinal}"!`)
        setModalSubir(false)
        setArchivosCarpeta([])
        setArchivoPortada(null)
        setProgresoSubida('')
        await cargarTodo()
      } catch (err) {
        toast.error(
          `Se subieron ${exitos} canciones antes de un error: ` + (err?.message || 'Error')
        )
        await cargarTodo()
      } finally {
        setSubiendo(false)
        setProgresoSubida('')
      }
      return
    }

    if (!titulo.trim() || !archivoAudio) {
      toast.error('Ingresa el título y selecciona un archivo de audio')
      return
    }

    setSubiendo(true)
    try {
      setProgresoSubida('Subiendo canción...')
      await subirUnArchivoAudio(archivoAudio, {
        titulo: titulo.trim(),
        artista: (artista || 'Artista independiente').trim(),
        genero: generoFinal
      })
      toast.success('¡Canción subida a SuscriTech Música!')
      setModalSubir(false)
      setTitulo('')
      setArtista('')
      setArchivoAudio(null)
      setArchivoPortada(null)
      await cargarTodo()
    } catch (err) {
      toast.error('Error al subir canción: ' + (err?.message || 'Error'))
    } finally {
      setSubiendo(false)
      setProgresoSubida('')
    }
  }

  const listaActiva = pestana === 'offline' ? offlineLista : canciones
  const filtradas = listaActiva.filter((c) => {
    const q = busqueda.trim().toLowerCase()
    if (!q) return true
    return (
      String(c.titulo || '').toLowerCase().includes(q) ||
      String(c.artista || '').toLowerCase().includes(q) ||
      String(c.genero || '').toLowerCase().includes(q)
    )
  })

  const restantesGratis = Math.max(0, LIMITE_GRATIS_CANCIONES - escuchadasGratisIds.length)

  return (
    <div
      style={{
        minHeight: '100vh',
        background: '#070a12',
        color: '#f8fafc',
        paddingBottom: 120
      }}
    >
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 100,
          background: 'rgba(7, 10, 18, 0.9)',
          backdropFilter: 'blur(14px)',
          borderBottom: '1px solid #1e293b',
          padding: '12px 16px'
        }}
      >
        <div
          style={{
            maxWidth: 1120,
            margin: '0 auto',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Link
              to="/"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '8px 14px',
                borderRadius: 999,
                background: '#0f1523',
                border: '1px solid #1e293b',
                color: '#f8fafc',
                textDecoration: 'none',
                fontSize: 12.5,
                fontWeight: 700
              }}
            >
              <ArrowLeft size={15} /> Volver a la tienda
            </Link>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Music size={20} color="#06b6d4" />
              <span style={{ fontFamily: 'var(--fuente-display)', fontWeight: 800, fontSize: 17 }}>
                SuscriTech Música
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {!online && (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  fontSize: 11.5,
                  fontWeight: 700,
                  padding: '6px 12px',
                  borderRadius: 999,
                  background: 'rgba(245, 158, 11, 0.15)',
                  color: '#fbbf24',
                  border: '1px solid rgba(245, 158, 11, 0.35)'
                }}
              >
                <WifiOff size={13} /> Sin conexión
              </span>
            )}

            <button
              type="button"
              onClick={() => {
                if (!usuario) {
                  setMostrarModalLogin(true)
                } else {
                  setModalSubir(true)
                }
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '8px 14px',
                borderRadius: 999,
                background: 'linear-gradient(135deg, #7c3aed, #06b6d4)',
                border: 'none',
                color: '#fff',
                fontSize: 12.5,
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              <Upload size={14} /> Subir música
            </button>

            {!usuario && (
              <Link
                to="/login"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '8px 14px',
                  borderRadius: 999,
                  background: 'rgba(6, 182, 212, 0.14)',
                  border: '1px solid rgba(6, 182, 212, 0.35)',
                  color: '#38bdf8',
                  textDecoration: 'none',
                  fontSize: 12.5,
                  fontWeight: 700
                }}
              >
                Crear cuenta
              </Link>
            )}
          </div>
        </div>
      </header>

      <div style={{ maxWidth: 1120, margin: '0 auto', padding: '24px 16px' }}>
        {!usuario && (
          <div
            style={{
              background: 'linear-gradient(135deg, rgba(124, 58, 237, 0.18), rgba(6, 182, 212, 0.14))',
              border: '1px solid rgba(56, 189, 248, 0.3)',
              borderRadius: 16,
              padding: '14px 18px',
              marginBottom: 20,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap'
            }}
          >
            <div>
              <p style={{ fontWeight: 700, fontSize: 14 }}>
                Prueba gratuita: te quedan <b>{restantesGratis}</b> de <b>{LIMITE_GRATIS_CANCIONES}</b> canciones gratis
              </p>
              <p style={{ fontSize: 12.5, color: '#cbd5e1', marginTop: 2 }}>
                Crea una cuenta gratis para escuchar todo el catálogo, guardar sin internet y subir tus propias pistas.
              </p>
            </div>
            <Link
              to="/login"
              style={{
                padding: '9px 16px',
                borderRadius: 10,
                background: '#06b6d4',
                color: '#070a12',
                fontWeight: 800,
                fontSize: 12.5,
                textDecoration: 'none'
              }}
            >
              Ingresar o registrarme
            </Link>
          </div>
        )}

        {/* Pestañas */}
        <div style={{ display: 'flex', gap: 10, marginBottom: 16, flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => setPestana('catalogo')}
            style={{
              padding: '10px 18px',
              borderRadius: 12,
              border: pestana === 'catalogo' ? '1.5px solid #06b6d4' : '1px solid #1e293b',
              background: pestana === 'catalogo' ? 'rgba(6, 182, 212, 0.14)' : '#0f1523',
              color: pestana === 'catalogo' ? '#38bdf8' : '#94a3b8',
              fontWeight: 700,
              fontSize: 13,
              cursor: 'pointer'
            }}
          >
            Catálogo ({canciones.length})
          </button>

          <button
            type="button"
            onClick={() => setPestana('offline')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 7,
              padding: '10px 18px',
              borderRadius: 12,
              border: pestana === 'offline' ? '1.5px solid #10b981' : '1px solid #1e293b',
              background: pestana === 'offline' ? 'rgba(16, 185, 129, 0.14)' : '#0f1523',
              color: pestana === 'offline' ? '#34d399' : '#94a3b8',
              fontWeight: 700,
              fontSize: 13,
              cursor: 'pointer'
            }}
          >
            <WifiOff size={15} /> Sin internet ({offlineLista.length})
          </button>

          <button
            type="button"
            onClick={() => setPestana('youtube')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 7,
              padding: '10px 18px',
              borderRadius: 12,
              border: pestana === 'youtube' ? '1.5px solid #ef4444' : '1px solid #1e293b',
              background: pestana === 'youtube' ? 'rgba(239, 68, 68, 0.14)' : '#0f1523',
              color: pestana === 'youtube' ? '#f87171' : '#94a3b8',
              fontWeight: 700,
              fontSize: 13,
              cursor: 'pointer'
            }}
          >
            <Youtube size={15} /> Buscar en YouTube
          </button>
        </div>

        {pestana === 'youtube' ? (
          <div>
            <form
              onSubmit={handleBuscarYoutube}
              style={{ display: 'flex', gap: 10, marginBottom: 18, flexWrap: 'wrap' }}
            >
              <input
                value={queryYt}
                onChange={(e) => setQueryYt(e.target.value)}
                placeholder="Buscar canción en YouTube para escuchar o bajar MP3..."
                style={{
                  flex: 1,
                  minWidth: 220,
                  padding: '11px 14px',
                  borderRadius: 12,
                  background: '#0f1523',
                  border: '1px solid #1e293b',
                  color: '#f8fafc',
                  fontSize: 13.5
                }}
              />
              <button
                type="submit"
                disabled={buscandoYt}
                className="btn-primary"
                style={{ padding: '11px 18px', borderRadius: 12 }}
              >
                {buscandoYt ? 'Buscando...' : 'Buscar'}
              </button>
            </form>

            {resultadosYt.length === 0 ? (
              <div
                style={{
                  background: '#0f1523',
                  border: '1px solid #1e293b',
                  borderRadius: 16,
                  padding: '36px 20px',
                  textAlign: 'center',
                  color: '#94a3b8'
                }}
              >
                Escribe el nombre de una canción o artista y asegúrate de tener tu miniservidor activo.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {resultadosYt.map((item) => {
                  const esEsta = cancionActual?.id === item.id
                  const estaSonando = esEsta && reproduciendo
                  return (
                    <div
                      key={item.id}
                      style={{
                        background: '#0f1523',
                        border: '1px solid #1e293b',
                        borderRadius: 14,
                        padding: '12px 16px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        flexWrap: 'wrap'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1 }}>
                        <button
                          type="button"
                          onClick={() => handleClickReproducir(item, false)}
                          style={{
                            width: 42,
                            height: 42,
                            borderRadius: '50%',
                            border: 'none',
                            background: 'linear-gradient(135deg, #7c3aed, #06b6d4)',
                            color: '#fff',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer'
                          }}
                        >
                          {estaSonando ? (
                            <Pause size={17} />
                          ) : (
                            <Play size={17} style={{ marginLeft: 2 }} />
                          )}
                        </button>
                        <div>
                          <p style={{ fontWeight: 700, fontSize: 14 }}>{item.titulo}</p>
                          <p style={{ fontSize: 12, color: '#94a3b8' }}>{item.artista}</p>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={descargandoId === item.id}
                        onClick={() => handleDescargarMp3(item)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          padding: '8px 12px',
                          borderRadius: 8,
                          background: '#131b2e',
                          border: '1px solid #1e293b',
                          color: '#38bdf8',
                          fontSize: 12,
                          fontWeight: 700,
                          cursor: 'pointer'
                        }}
                      >
                        <Download size={14} />
                        {descargandoId === item.id ? 'Convirtiendo...' : 'Descargar MP3'}
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        ) : (
          <>
            <div style={{ position: 'relative', marginBottom: 20 }}>
              <Search
                size={16}
                style={{
                  position: 'absolute',
                  left: 14,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: '#94a3b8'
                }}
              />
              <input
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Buscar canción, artista o género..."
                style={{
                  width: '100%',
                  padding: '11px 14px 11px 40px',
                  borderRadius: 12,
                  background: '#0f1523',
                  border: '1px solid #1e293b',
                  color: '#f8fafc',
                  fontSize: 13.5
                }}
              />
            </div>

            {cargando ? (
              <div className="spinner" />
            ) : filtradas.length === 0 ? (
              <div
                style={{
                  background: '#0f1523',
                  border: '1px solid #1e293b',
                  borderRadius: 16,
                  padding: '36px 20px',
                  textAlign: 'center',
                  color: '#94a3b8'
                }}
              >
                {pestana === 'offline'
                  ? 'Aún no tienes canciones guardadas para escuchar sin internet.'
                  : 'No hay canciones disponibles en este momento.'}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {filtradas.map((cancion) => {
                  const esEsta = cancionActual?.id === cancion.id
                  const estaSonando = esEsta && reproduciendo
                  const estaGuardadaOffline = idsOfflineSet.has(cancion.id)
                  const puedeBorrar = usuario && (!cancion.subido_por || cancion.subido_por === usuario.id)
                  const bloqueadaPorLimite =
                    !usuario &&
                    pestana !== 'offline' &&
                    !estaGuardadaOffline &&
                    !escuchadasGratisIds.includes(cancion.id) &&
                    escuchadasGratisIds.length >= LIMITE_GRATIS_CANCIONES

                  return (
                    <div
                      key={cancion.id}
                      style={{
                        background: esEsta ? 'rgba(6, 182, 212, 0.08)' : '#0f1523',
                        border: esEsta ? '1px solid rgba(6, 182, 212, 0.45)' : '1px solid #1e293b',
                        borderRadius: 14,
                        padding: '12px 16px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        flexWrap: 'wrap'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1, minWidth: 200 }}>
                        <button
                          type="button"
                          onClick={() => handleClickReproducir(cancion, pestana === 'offline')}
                          style={{
                            width: 42,
                            height: 42,
                            borderRadius: '50%',
                            border: 'none',
                            background: bloqueadaPorLimite
                              ? '#1e293b'
                              : 'linear-gradient(135deg, #7c3aed, #06b6d4)',
                            color: '#fff',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                            flexShrink: 0
                          }}
                        >
                          {bloqueadaPorLimite ? (
                            <Lock size={16} color="#94a3b8" />
                          ) : estaSonando ? (
                            <Pause size={17} />
                          ) : (
                            <Play size={17} style={{ marginLeft: 2 }} />
                          )}
                        </button>

                        <div>
                          <p style={{ fontWeight: 700, fontSize: 14.5 }}>{cancion.titulo}</p>
                          <p style={{ fontSize: 12.5, color: '#94a3b8' }}>
                            {cancion.artista || 'Artista independiente'} ·{' '}
                            <span style={{ color: '#38bdf8' }}>{cancion.genero || 'General'}</span>
                          </p>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        {pestana === 'catalogo' && (
                          estaGuardadaOffline ? (
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 5,
                                fontSize: 12,
                                fontWeight: 700,
                                color: '#34d399',
                                padding: '6px 10px',
                                borderRadius: 8,
                                background: 'rgba(16, 185, 129, 0.12)'
                              }}
                            >
                              <CheckCircle2 size={14} /> Sin internet listo
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={guardandoId === cancion.id}
                              onClick={() => handleGuardarOffline(cancion)}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 6,
                                padding: '7px 12px',
                                borderRadius: 8,
                                background: '#131b2e',
                                border: '1px solid #1e293b',
                                color: '#e2e8f0',
                                fontSize: 12,
                                fontWeight: 600,
                                cursor: 'pointer'
                              }}
                            >
                              <Download size={14} />
                              {guardandoId === cancion.id ? 'Guardando...' : 'Guardar sin internet'}
                            </button>
                          )
                        )}

                        {pestana === 'catalogo' && puedeBorrar && (
                          <button
                            type="button"
                            disabled={eliminandoId === cancion.id}
                            onClick={() => handleEliminarCancionCatalogo(cancion)}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                              padding: '7px 10px',
                              borderRadius: 8,
                              background: 'rgba(239, 68, 68, 0.12)',
                              border: '1px solid rgba(239, 68, 68, 0.3)',
                              color: '#f87171',
                              fontSize: 12,
                              fontWeight: 600,
                              cursor: 'pointer'
                            }}
                          >
                            <Trash2 size={14} /> {eliminandoId === cancion.id ? 'Borrando...' : 'Eliminar'}
                          </button>
                        )}

                        {pestana === 'offline' && (
                          <button
                            type="button"
                            onClick={() => handleQuitarOffline(cancion.id)}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                              padding: '7px 12px',
                              borderRadius: 8,
                              background: 'rgba(239, 68, 68, 0.12)',
                              border: '1px solid rgba(239, 68, 68, 0.3)',
                              color: '#f87171',
                              fontSize: 12,
                              fontWeight: 600,
                              cursor: 'pointer'
                            }}
                          >
                            <Trash2 size={14} /> Quitar
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </>
        )}
      </div>

      {/* Modal cuando se agotan las 5 canciones gratis */}
      {mostrarModalLogin && !usuario && (
        <div
          onClick={() => setMostrarModalLogin(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(3, 6, 14, 0.82)',
            zIndex: 320,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: 420,
              background: '#0f1523',
              border: '1px solid rgba(6, 182, 212, 0.4)',
              borderRadius: 20,
              padding: 24,
              textAlign: 'center'
            }}
          >
            <h3 style={{ fontFamily: 'var(--fuente-display)', fontSize: 20, fontWeight: 800, marginBottom: 8 }}>
              Desbloquea toda la música
            </h3>
            <p style={{ fontSize: 13.5, color: '#cbd5e1', marginBottom: 20, lineHeight: 1.5 }}>
              Ya escuchaste tus {LIMITE_GRATIS_CANCIONES} canciones gratuitas. Crea tu cuenta o inicia sesión para seguir reproduciendo, guardar sin internet y subir música.
            </p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
              <button
                type="button"
                onClick={() => setMostrarModalLogin(false)}
                style={{
                  padding: '10px 16px',
                  borderRadius: 10,
                  background: '#1e293b',
                  border: 'none',
                  color: '#cbd5e1',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                Cerrar
              </button>
              <Link
                to="/login"
                style={{
                  padding: '10px 18px',
                  borderRadius: 10,
                  background: 'linear-gradient(135deg, #7c3aed, #06b6d4)',
                  color: '#fff',
                  fontWeight: 800,
                  textDecoration: 'none'
                }}
              >
                Crear cuenta / Iniciar sesión
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* Modal para subir carpeta o archivo individual */}
      {modalSubir && (
        <div
          onClick={() => !subiendo && setModalSubir(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(3, 6, 14, 0.82)',
            zIndex: 320,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: 480,
              background: '#0f1523',
              border: '1px solid #1e293b',
              borderRadius: 20,
              padding: 24
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h3 style={{ fontFamily: 'var(--fuente-display)', fontSize: 18, fontWeight: 800 }}>
                Subir música a SuscriTech Música
              </h3>
              <button
                type="button"
                disabled={subiendo}
                onClick={() => setModalSubir(false)}
                style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer' }}
              >
                <X size={20} />
              </button>
            </div>

            <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
              <button
                type="button"
                onClick={() => setModoSubida('carpeta')}
                style={{
                  flex: 1,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  padding: '8px 10px',
                  borderRadius: 10,
                  border: modoSubida === 'carpeta' ? '1.5px solid #06b6d4' : '1px solid #1e293b',
                  background: modoSubida === 'carpeta' ? 'rgba(6, 182, 212, 0.14)' : '#131b2e',
                  color: modoSubida === 'carpeta' ? '#38bdf8' : '#94a3b8',
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                <FolderUp size={15} /> Carpeta completa
              </button>

              <button
                type="button"
                onClick={() => setModoSubida('archivo')}
                style={{
                  flex: 1,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  padding: '8px 10px',
                  borderRadius: 10,
                  border: modoSubida === 'archivo' ? '1.5px solid #7c3aed' : '1px solid #1e293b',
                  background: modoSubida === 'archivo' ? 'rgba(124, 58, 237, 0.16)' : '#131b2e',
                  color: modoSubida === 'archivo' ? '#c4b5fd' : '#94a3b8',
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                <FileAudio size={15} /> Una canción
              </button>
            </div>

            <form onSubmit={handleSubirCancion} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                  Género para {modoSubida === 'carpeta' ? 'todas las canciones de la carpeta' : 'la canción'} *
                </label>
                <input
                  value={genero}
                  onChange={(e) => setGenero(e.target.value)}
                  placeholder="Ej: Cumbia"
                  required
                />
              </div>

              {modoSubida === 'carpeta' ? (
                <div>
                  <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                    Seleccionar carpeta de música *
                  </label>
                  <input
                    type="file"
                    webkitdirectory="true"
                    directory="true"
                    multiple
                    onChange={handleSeleccionarCarpeta}
                    required
                  />
                  {archivosCarpeta.length > 0 && (
                    <p style={{ fontSize: 12, color: '#38bdf8', marginTop: 6 }}>
                      {archivosCarpeta.length} archivos de audio detectados. Se asignará el género &ldquo;{genero}&rdquo; a todos.
                    </p>
                  )}
                </div>
              ) : (
                <>
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                      Archivo de audio * (autocompleta título y artista)
                    </label>
                    <input
                      type="file"
                      accept="audio/*"
                      onChange={handleSeleccionarArchivo}
                      required
                    />
                  </div>

                  <div>
                    <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Título *</label>
                    <input
                      value={titulo}
                      onChange={(e) => setTitulo(e.target.value)}
                      placeholder="Ej: Motor y Motivo"
                      required
                    />
                  </div>

                  <div>
                    <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Artista / Grupo</label>
                    <input
                      value={artista}
                      onChange={(e) => setArtista(e.target.value)}
                      placeholder="Ej: Grupo 5"
                    />
                  </div>
                </>
              )}

              <div>
                <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                  Portada (opcional)
                </label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => setArchivoPortada(e.target.files?.[0] || null)}
                />
              </div>

              {progresoSubida && (
                <p style={{ fontSize: 12, color: '#34d399', fontWeight: 600 }}>{progresoSubida}</p>
              )}

              <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
                <button
                  type="button"
                  disabled={subiendo}
                  onClick={() => setModalSubir(false)}
                  className="btn-ghost"
                  style={{ flex: 1, justifyContent: 'center' }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={subiendo}
                  className="btn-primary"
                  style={{ flex: 1, justifyContent: 'center' }}
                >
                  {subiendo ? 'Subiendo...' : modoSubida === 'carpeta' ? 'Subir carpeta' : 'Publicar canción'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
