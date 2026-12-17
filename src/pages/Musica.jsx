import { useEffect, useMemo, useRef, useState } from 'react'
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
  FolderUp,
  FileAudio,
  MoreVertical,
  Heart,
  ListMusic,
  ListPlus,
  Clock,
  Plus,
  Library,
  Disc3,
  Pencil,
  Check,
  Laptop,
  Sparkles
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

const API_MUSICA_URL =
  import.meta.env.VITE_API_MUSICA_URL || 'https://suscritech-musica-api.onrender.com'
const FORMATOS_AUDIO = /\.(mp3|m4a|ogg|wav|webm|aac|flac)$/i
const STORAGE_RECIENTES = 'suscritech_musica_recientes_v1'
const DURACION_MINIMA_SEGUNDOS = 60

function formatearDuracion(segundos) {
  const num = Number(segundos)
  if (!Number.isFinite(num) || num <= 0) return null
  const total = Math.floor(num)
  const mins = Math.floor(total / 60)
  const secs = total % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

function normalizarTextoClave(valor = '') {
  return String(valor || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function extraerCantanteYTitulo(tituloCrudo = '', canalCrudo = '') {
  const limpioTitulo = String(tituloCrudo || '').trim()
  const limpioCanal = String(canalCrudo || '').trim()
  const partes = limpioTitulo.split(/\s+[-–—|]\s+/)
  if (partes.length >= 2 && partes[0].length <= 45) {
    return {
      artista: partes[0].trim(),
      titulo: partes.slice(1).join(' - ').trim() || limpioTitulo
    }
  }
  return {
    artista: limpioCanal || 'Artista independiente',
    titulo: limpioTitulo || 'Sin título'
  }
}

function esDuplicadoCancion(candidata, listaExistente = []) {
  const t1 = normalizarTextoClave(candidata?.titulo)
  const a1 = normalizarTextoClave(candidata?.artista)
  const d1 = Number(candidata?.duracion)

  return listaExistente.find((item) => {
    const t2 = normalizarTextoClave(item?.titulo)
    const a2 = normalizarTextoClave(item?.artista)
    const d2 = Number(item?.duracion)
    const mismoTituloYArtista = Boolean(t1 && t1 === t2 && a1 === a2)
    if (!mismoTituloYArtista) return false
    if (Number.isFinite(d1) && d1 > 0 && Number.isFinite(d2) && d2 > 0) {
      return Math.abs(d1 - d2) <= 6
    }
    return true
  })
}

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

function leerRecientesLocal() {
  try {
    const raw = localStorage.getItem(STORAGE_RECIENTES)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch (_) {
    return []
  }
}

function guardarRecientesLocal(lista) {
  try {
    localStorage.setItem(STORAGE_RECIENTES, JSON.stringify(lista.slice(0, 30)))
  } catch (_) {}
}

function resetearElementosAudioAlInicio() {
  try {
    const audios = document.querySelectorAll('audio')
    audios.forEach((el) => {
      try {
        el.pause()
        el.currentTime = 0
      } catch (_) {}
    })
  } catch (_) {}
}

export default function Musica() {
  const { usuario } = useAuth()
  const {
    cancionActual,
    reproduciendo,
    cola,
    setCola,
    escuchadasGratisIds,
    mostrarModalLogin,
    setMostrarModalLogin,
    reproducirCancion,
    togglePlay
  } = useMusica()

  const cargandoReproduccionRef = useRef(false)

  const [canciones, setCanciones] = useState([])
  const [offlineLista, setOfflineLista] = useState([])
  const [recientesLista, setRecientesLista] = useState(() => leerRecientesLocal())
  const [favoritosIds, setFavoritosIds] = useState([])
  const [playlists, setPlaylists] = useState([])
  const [playlistCancionesMap, setPlaylistCancionesMap] = useState({})
  const [playlistActivaId, setPlaylistActivaId] = useState(null)
  const [modoAutoRecomendacion, setModoAutoRecomendacion] = useState(false)

  const [servidorActivo, setServidorActivo] = useState(false)
  const [verificandoServidor, setVerificandoServidor] = useState(true)

  const [editandoPlaylistId, setEditandoPlaylistId] = useState(null)
  const [nombreEditPlaylist, setNombreEditPlaylist] = useState('')
  const [guardandoPlaylistEdicion, setGuardandoPlaylistEdicion] = useState(false)
  const [eliminandoPlaylistId, setEliminandoPlaylistId] = useState(null)

  const [cargando, setCargando] = useState(true)
  const [pestana, setPestana] = useState('catalogo')
  const [busqueda, setBusqueda] = useState('')
  const [generoSeleccionado, setGeneroSeleccionado] = useState('Todos')
  const [resultadosExternos, setResultadosExternos] = useState([])
  const [buscandoExternos, setBuscandoExternos] = useState(false)
  const [preparandoId, setPreparandoId] = useState(null)

  const [guardandoId, setGuardandoId] = useState(null)
  const [eliminandoId, setEliminandoId] = useState(null)
  const [menuAbiertoId, setMenuAbiertoId] = useState(null)
  const [online, setOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  )

  const [cancionParaPlaylist, setCancionParaPlaylist] = useState(null)
  const [nombreNuevaPlaylist, setNombreNuevaPlaylist] = useState('')
  const [creandoPlaylist, setCreandoPlaylist] = useState(false)

  // Subida con opción de destino: catálogo general o directa a playlist
  const [modalSubir, setModalSubir] = useState(false)
  const [modoSubida, setModoSubida] = useState('carpeta')
  const [destinoSubida, setDestinoSubida] = useState('catalogo') // 'catalogo' | 'playlist'
  const [playlistDestinoId, setPlaylistDestinoId] = useState('')
  const [nuevaPlaylistSubida, setNuevaPlaylistSubida] = useState('')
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
    let cancelado = false
    async function comprobarServidorLocal() {
      if (!navigator.onLine) {
        if (!cancelado) {
          setServidorActivo(false)
          setVerificandoServidor(false)
        }
        return
      }
      try {
        const base = API_MUSICA_URL.replace(/\/$/, '')
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), 3500)
        const resp = await fetch(`${base}/api/estado`, { signal: controller.signal })
        clearTimeout(timer)
        if (!cancelado) {
          setServidorActivo(resp.ok)
          setVerificandoServidor(false)
        }
      } catch (_) {
        if (!cancelado) {
          setServidorActivo(false)
          setVerificandoServidor(false)
        }
      }
    }

    comprobarServidorLocal()
    const intervalo = setInterval(comprobarServidorLocal, 12000)
    return () => {
      cancelado = true
      clearInterval(intervalo)
    }
  }, [online])

  useEffect(() => {
    cargarTodo()
    if (!navigator.onLine) {
      setPestana('offline')
    }
  }, [usuario?.id])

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

        if (usuario?.id) {
          const { data: favData, error: favErr } = await supabase
            .from('favoritos_musica')
            .select('cancion_id')
            .eq('usuario_id', usuario.id)

          if (!favErr && Array.isArray(favData)) {
            setFavoritosIds(favData.map((f) => f.cancion_id))
          }

          const { data: plData, error: plErr } = await supabase
            .from('playlists')
            .select('*')
            .eq('usuario_id', usuario.id)
            .order('created_at', { ascending: false })

          if (!plErr && Array.isArray(plData)) {
            setPlaylists(plData)
            if (plData.length > 0) {
              setPlaylistActivaId((prev) => prev || plData[0].id)
              setPlaylistDestinoId((prev) => prev || plData[0].id)
              const idsPl = plData.map((p) => p.id)
              const { data: itemsPl } = await supabase
                .from('playlist_canciones')
                .select('playlist_id, cancion_id')
                .in('playlist_id', idsPl)

              const mapa = {}
              for (const p of plData) mapa[p.id] = []
              for (const row of itemsPl || []) {
                if (!mapa[row.playlist_id]) mapa[row.playlist_id] = []
                if (!mapa[row.playlist_id].includes(row.cancion_id)) {
                  mapa[row.playlist_id].push(row.cancion_id)
                }
              }
              setPlaylistCancionesMap(mapa)
            } else {
              setPlaylistActivaId(null)
              setPlaylistCancionesMap({})
              setPlaylistDestinoId('')
            }
          }
        } else {
          setFavoritosIds([])
          setPlaylists([])
          setPlaylistCancionesMap({})
          setPlaylistActivaId(null)
          setPlaylistDestinoId('')
        }
      }
    } catch (err) {
      console.error('Error cargando música:', err)
    } finally {
      setCargando(false)
    }
  }

  function registrarReciente(cancion) {
    if (!cancion?.id) return
    const limpia = {
      id: cancion.id,
      titulo: cancion.titulo,
      artista: cancion.artista || 'Artista independiente',
      genero: cancion.genero || 'General',
      duracion: cancion.duracion || null,
      portada_url: cancion.portada_url || null,
      audio_url: cancion.audio_url
    }
    const nueva = [limpia, ...recientesLista.filter((r) => r.id !== limpia.id)].slice(0, 30)
    setRecientesLista(nueva)
    guardarRecientesLocal(nueva)
  }

  function construirColaConRecomendaciones(cancionBase, idsExcluirSet) {
    const generoBase = String(cancionBase?.genero || '').trim().toLowerCase()
    const candidatos = canciones.filter((c) => c?.id && !idsExcluirSet.has(c.id))

    const mismoGenero = candidatos.filter(
      (c) => String(c.genero || '').trim().toLowerCase() === generoBase
    )
    const otrosGeneros = candidatos.filter(
      (c) => String(c.genero || '').trim().toLowerCase() !== generoBase
    )

    return [...mismoGenero, ...otrosGeneros].map((item) => ({
      ...item,
      esOffline: false,
      esRecomendacionAuto: true
    }))
  }

  useEffect(() => {
    if (!cancionActual?.id || pestana !== 'playlists' || !playlistActivaId) return
    const idsEnPlaylist = new Set(playlistCancionesMap[playlistActivaId] || [])
    if (!idsEnPlaylist.size || !Array.isArray(cola) || !cola.length) return

    const idxActual = cola.findIndex((item) => item?.id === cancionActual.id)
    const esUltimaDeCola = idxActual === cola.length - 1
    if (!esUltimaDeCola) return

    const excluidos = new Set([
      ...idsEnPlaylist,
      ...recientesLista.map((r) => r.id),
      cancionActual.id
    ])
    const recomendadas = construirColaConRecomendaciones(cancionActual, excluidos)
    if (recomendadas.length > 0) {
      setCola([...cola, ...recomendadas])
      setModoAutoRecomendacion(true)
    }
  }, [cancionActual?.id, cola, pestana, playlistActivaId, playlistCancionesMap, canciones, recientesLista])

  // Solo géneros reales (nunca YouTube ni SoundCloud)
  const generosDisponibles = useMemo(() => {
    const setGen = new Set(['Todos'])
    for (const c of canciones) {
      const g = String(c?.genero || '').trim()
      if (!g) continue
      const low = g.toLowerCase()
      if (low === 'youtube' || low === 'soundcloud' || low === 'web') continue
      setGen.add(g)
    }
    return Array.from(setGen)
  }, [canciones])

  const idsOfflineSet = new Set(offlineLista.map((c) => c.id))
  const idsFavoritosSet = new Set(favoritosIds)

  const catalogoFiltrado = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    return canciones.filter((c) => {
      const coincideGenero =
        generoSeleccionado === 'Todos' ||
        String(c.genero || '').trim().toLowerCase() === generoSeleccionado.toLowerCase()
      if (!coincideGenero) return false
      if (!q) return true
      return (
        String(c.titulo || '').toLowerCase().includes(q) ||
        String(c.artista || '').toLowerCase().includes(q) ||
        String(c.genero || '').toLowerCase().includes(q)
      )
    })
  }, [canciones, busqueda, generoSeleccionado])

  async function buscarExternos(texto) {
    const limpio = String(texto || '').trim()
    if (!limpio || !navigator.onLine) return
    if (!servidorActivo) {
      toast('La búsqueda externa está activa cuando tu laptop está encendida.', {
        icon: '💻'
      })
      return
    }
    setBuscandoExternos(true)
    try {
      const base = API_MUSICA_URL.replace(/\/$/, '')
      const respYt = await fetch(`${base}/api/buscar?q=${encodeURIComponent(limpio)}`)
      const combinados = []

      if (respYt.ok) {
        const dataYt = await respYt.json()
        for (const r of dataYt?.resultados || []) {
          if (!r?.id) continue
          const durSeg = Number(r.duracion)
          if (Number.isFinite(durSeg) && durSeg < DURACION_MINIMA_SEGUNDOS) continue

          const parsed = extraerCantanteYTitulo(r.titulo, r.canal)
          const candidata = {
            id: `yt_${r.id}`,
            extId: r.id,
            esExterno: true,
            titulo: parsed.titulo,
            artista: parsed.artista,
            genero: 'General',
            duracion: Number.isFinite(durSeg) && durSeg > 0 ? durSeg : null,
            portada_url: r.thumbnail || null,
            audio_url: null,
            descargar_url: `${base}/api/descargar-mp3?id=${encodeURIComponent(r.id)}`
          }

          if (!esDuplicadoCancion(candidata, canciones)) {
            combinados.push(candidata)
          }
        }
      }

      setResultadosExternos(combinados)
    } catch (err) {
      toast.error('Error al buscar: ' + (err?.message || 'Revisa el servidor de tu laptop'))
    } finally {
      setBuscandoExternos(false)
    }
  }

  async function handleSubmitBuscador(e) {
    e.preventDefault()
    if (!busqueda.trim()) {
      setResultadosExternos([])
      return
    }
    setPestana('catalogo')
    if (servidorActivo) {
      await buscarExternos(busqueda.trim())
    }
  }

  async function cachearAudioEnSupabase(blob, cancionMeta) {
    if (!usuario?.id || !blob || blob.size < 1024) return null

    // Evita duplicar si ya existe una canción igual en el catálogo
    const yaExiste = esDuplicadoCancion(cancionMeta, canciones)
    if (yaExiste) return yaExiste

    const timestamp = Date.now()
    const limpio = String(cancionMeta.titulo || 'pista')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 35)

    const rutaAudio = `${usuario.id}/cache_${timestamp}_${limpio}.mp3`
    const archivoAudio = new File([blob], `${limpio}.mp3`, { type: 'audio/mpeg' })

    const { error: errUp } = await supabase.storage
      .from('musica')
      .upload(rutaAudio, archivoAudio, { upsert: false, contentType: 'audio/mpeg' })
    if (errUp) return null

    const { data: urlData } = supabase.storage.from('musica').getPublicUrl(rutaAudio)
    const audioUrlPublica = urlData?.publicUrl
    if (!audioUrlPublica) return null

    const { data: inserted, error: errDb } = await supabase
      .from('canciones')
      .insert({
        titulo: cancionMeta.titulo,
        artista: cancionMeta.artista || 'Artista independiente',
        genero: cancionMeta.genero || 'General',
        duracion: cancionMeta.duracion || null,
        portada_url: cancionMeta.portada_url || null,
        audio_url: audioUrlPublica,
        subido_por: usuario.id,
        activo: true
      })
      .select()
      .single()

    if (errDb || !inserted) return null
    return inserted
  }

  async function handleClickReproducir(cancion, esOffline = false, colaPersonalizada = null) {
    setMenuAbiertoId(null)

    if (
      cancionActual?.id === cancion.id &&
      Boolean(cancionActual?.esOffline) === esOffline
    ) {
      togglePlay()
      return
    }

    // Evita que se disparen múltiples descargas/reproducciones simultáneas al hacer clic varias veces
    if (cargandoReproduccionRef.current || preparandoId) {
      return
    }

    // Si ya existe una canción equivalente en el catálogo, reproduce esa directamente sin descargar de nuevo
    if (cancion.esExterno) {
      const existenteEnCatalogo = esDuplicadoCancion(cancion, canciones)
      if (existenteEnCatalogo?.audio_url) {
        resetearElementosAudioAlInicio()
        const permitida = reproducirCancion(
          { ...existenteEnCatalogo, esOffline: false, currentTime: 0 },
          {
            usuarioLogueado: Boolean(usuario),
            esOffline: false,
            nuevaCola: colaPersonalizada || [existenteEnCatalogo]
          }
        )
        if (permitida) registrarReciente(existenteEnCatalogo)
        return
      }
    }

    resetearElementosAudioAlInicio()

    if (cancion.esExterno && !cancion.audio_url) {
      if (!cancion.descargar_url) {
        toast('Esta pista no tiene audio directo disponible.', { icon: 'ℹ️' })
        return
      }
      cargandoReproduccionRef.current = true
      setPreparandoId(cancion.id)
      try {
        const resp = await fetch(cancion.descargar_url)
        if (!resp.ok) throw new Error('No se pudo generar el MP3')
        const blob = await resp.blob()
        if (!blob || blob.size < 1024) throw new Error('Audio vacío')
        const urlBlob = URL.createObjectURL(blob)

        let cancionFinal = { ...cancion, audio_url: urlBlob, esExterno: false }
        if (usuario?.id) {
          const guardada = await cachearAudioEnSupabase(blob, cancion)
          if (guardada) {
            cancionFinal = { ...guardada, audio_url: urlBlob }
            setCanciones((prev) =>
              prev.some((c) => c.id === guardada.id) ? prev : [guardada, ...prev]
            )
            setResultadosExternos((prev) => prev.filter((r) => r.id !== cancion.id))
          }
        }

        const colaList = (colaPersonalizada || [cancionFinal]).map((item) =>
          item.id === cancion.id ? cancionFinal : { ...item, esOffline: false }
        )

        const permitida = reproducirCancion(
          { ...cancionFinal, esOffline: false, currentTime: 0 },
          { usuarioLogueado: Boolean(usuario), esOffline: false, nuevaCola: colaList }
        )
        if (!permitida) {
          toast('Alcanzaste el límite de 5 canciones gratis. Crea una cuenta para escuchar todo.', {
            icon: '🔒'
          })
          return
        }
        registrarReciente(cancionFinal)
      } catch (err) {
        toast.error('No se pudo reproducir: ' + (err?.message || 'Error'))
      } finally {
        cargandoReproduccionRef.current = false
        setPreparandoId(null)
      }
      return
    }

    let origenCola =
      colaPersonalizada ||
      (pestana === 'offline' || esOffline
        ? offlineLista.map((item) => ({ ...item, esOffline: true }))
        : catalogoFiltrado.map((item) => ({ ...item, esOffline: false })))

    if (pestana === 'playlists' && playlistActivaId) {
      const idsEnPlaylist = new Set(playlistCancionesMap[playlistActivaId] || [])
      const excluidos = new Set([...idsEnPlaylist, ...recientesLista.map((r) => r.id)])
      const recomendadas = construirColaConRecomendaciones(cancion, excluidos)
      origenCola = [...origenCola, ...recomendadas]
      setModoAutoRecomendacion(false)
    } else {
      setModoAutoRecomendacion(false)
    }

    const permitida = reproducirCancion(
      { ...cancion, esOffline, currentTime: 0 },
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
      return
    }

    registrarReciente(cancion)
  }

  function handleAgregarACola(cancion) {
    setMenuAbiertoId(null)
    const itemCola = { ...cancion, esOffline: pestana === 'offline' }
    if (!cancionActual) {
      handleClickReproducir(itemCola, pestana === 'offline', [itemCola])
      return
    }
    const nuevaCola = [...(Array.isArray(cola) ? cola : []), itemCola]
    setCola(nuevaCola)
    toast.success(`"${cancion.titulo}" agregada a la cola`)
  }

  async function handleToggleFavorito(cancion) {
    setMenuAbiertoId(null)
    if (!usuario?.id) {
      setMostrarModalLogin(true)
      return
    }
    const yaEsFav = idsFavoritosSet.has(cancion.id)
    try {
      if (yaEsFav) {
        await supabase
          .from('favoritos_musica')
          .delete()
          .eq('usuario_id', usuario.id)
          .eq('cancion_id', cancion.id)
        setFavoritosIds((prev) => prev.filter((id) => id !== cancion.id))
        toast.success('Quitada de favoritos')
      } else {
        await supabase.from('favoritos_musica').insert({
          usuario_id: usuario.id,
          cancion_id: cancion.id
        })
        setFavoritosIds((prev) => [...prev, cancion.id])
        toast.success('Agregada a favoritos')
      }
    } catch (err) {
      toast.error('No se pudo actualizar favoritos')
    }
  }

  async function handleCrearPlaylist(e) {
    e.preventDefault()
    if (!usuario?.id) {
      setMostrarModalLogin(true)
      return
    }
    const limpio = nombreNuevaPlaylist.trim()
    if (!limpio) return
    setCreandoPlaylist(true)
    try {
      const { data, error } = await supabase
        .from('playlists')
        .insert({ usuario_id: usuario.id, nombre: limpio })
        .select()
        .single()
      if (error) throw error

      setPlaylists((prev) => [data, ...prev])
      setPlaylistCancionesMap((prev) => ({ ...prev, [data.id]: [] }))
      setPlaylistActivaId(data.id)
      setPlaylistDestinoId(data.id)
      setNombreNuevaPlaylist('')

      if (cancionParaPlaylist?.id) {
        await handleAgregarCancionAPlaylist(data.id, cancionParaPlaylist.id)
        setCancionParaPlaylist(null)
      } else {
        toast.success(`Playlist "${limpio}" creada`)
      }
    } catch (err) {
      toast.error('No se pudo crear la playlist: ' + (err?.message || 'Error'))
    } finally {
      setCreandoPlaylist(false)
    }
  }

  function iniciarEdicionPlaylist(pl) {
    setEditandoPlaylistId(pl.id)
    setNombreEditPlaylist(pl.nombre || '')
  }

  async function handleGuardarNombrePlaylist(e, playlistId) {
    e.preventDefault()
    if (!usuario?.id || !playlistId) return
    const limpio = nombreEditPlaylist.trim()
    if (!limpio) {
      toast.error('El nombre de la playlist no puede estar vacío')
      return
    }
    setGuardandoPlaylistEdicion(true)
    try {
      const { error } = await supabase
        .from('playlists')
        .update({ nombre: limpio })
        .eq('id', playlistId)
        .eq('usuario_id', usuario.id)

      if (error) throw error

      setPlaylists((prev) =>
        prev.map((p) => (p.id === playlistId ? { ...p, nombre: limpio } : p))
      )
      setEditandoPlaylistId(null)
      setNombreEditPlaylist('')
      toast.success('Nombre de playlist actualizado')
    } catch (err) {
      toast.error('No se pudo editar la playlist: ' + (err?.message || 'Error'))
    } finally {
      setGuardandoPlaylistEdicion(false)
    }
  }

  async function handleEliminarPlaylist(pl) {
    if (!usuario?.id || !pl?.id) return
    const confirmar = window.confirm(
      `¿Eliminar la playlist "${pl.nombre}"? Esta acción no borra las canciones del catálogo.`
    )
    if (!confirmar) return

    setEliminandoPlaylistId(pl.id)
    try {
      await supabase.from('playlist_canciones').delete().eq('playlist_id', pl.id)
      const { error } = await supabase
        .from('playlists')
        .delete()
        .eq('id', pl.id)
        .eq('usuario_id', usuario.id)

      if (error) throw error

      const restantes = playlists.filter((p) => p.id !== pl.id)
      setPlaylists(restantes)
      setPlaylistCancionesMap((prev) => {
        const copia = { ...prev }
        delete copia[pl.id]
        return copia
      })
      if (editandoPlaylistId === pl.id) {
        setEditandoPlaylistId(null)
        setNombreEditPlaylist('')
      }
      if (playlistActivaId === pl.id) {
        setPlaylistActivaId(restantes[0]?.id || null)
      }
      toast.success(`Playlist "${pl.nombre}" eliminada`)
    } catch (err) {
      toast.error('No se pudo eliminar la playlist: ' + (err?.message || 'Error'))
    } finally {
      setEliminandoPlaylistId(null)
    }
  }

  async function handleAgregarCancionAPlaylist(playlistId, cancionId) {
    if (!usuario?.id) {
      setMostrarModalLogin(true)
      return
    }
    const yaEsta = (playlistCancionesMap[playlistId] || []).includes(cancionId)
    if (yaEsta) {
      toast('Esta canción ya está en esa playlist', { icon: 'ℹ️' })
      return
    }
    try {
      const { error } = await supabase.from('playlist_canciones').insert({
        playlist_id: playlistId,
        cancion_id: cancionId
      })
      if (error && !String(error.message || '').includes('duplicate')) {
        throw error
      }
      setPlaylistCancionesMap((prev) => {
        const actuales = prev[playlistId] || []
        if (actuales.includes(cancionId)) return prev
        return { ...prev, [playlistId]: [...actuales, cancionId] }
      })
      setCancionParaPlaylist(null)
      toast.success('Canción agregada a la playlist')
    } catch (err) {
      toast.error('No se pudo agregar a la playlist')
    }
  }

  async function handleGuardarOffline(cancion) {
    setMenuAbiertoId(null)
    if (!cancion.audio_url) {
      toast('Esta pista no tiene audio disponible para guardar sin internet', { icon: 'ℹ️' })
      return
    }
    setGuardandoId(cancion.id)
    try {
      let objetivo = cancion
      const resp = await fetch(cancion.audio_url)
      if (resp.ok) {
        const blob = await resp.blob()
        objetivo = { ...cancion, audio_url: URL.createObjectURL(blob) }
      }
      await guardarCancionOffline(objetivo)
      const actualizadas = await obtenerCancionesOffline()
      setOfflineLista(actualizadas)
      toast.success(`"${cancion.titulo}" guardada para escuchar sin internet`)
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
    setMenuAbiertoId(null)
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

      setCanciones((prev) => prev.filter((c) => c.id !== cancion.id))
      toast.success(`"${cancion.titulo}" eliminada`)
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

  async function resolverPlaylistDestinoId() {
    if (destinoSubida !== 'playlist') return null

    const nombreNueva = nuevaPlaylistSubida.trim()
    if (nombreNueva) {
      const { data, error } = await supabase
        .from('playlists')
        .insert({ usuario_id: usuario.id, nombre: nombreNueva })
        .select()
        .single()
      if (error) throw error
      setPlaylists((prev) => [data, ...prev])
      setPlaylistCancionesMap((prev) => ({ ...prev, [data.id]: [] }))
      setPlaylistActivaId(data.id)
      setPlaylistDestinoId(data.id)
      setNuevaPlaylistSubida('')
      return data.id
    }

    if (playlistDestinoId) return playlistDestinoId
    if (playlists.length > 0) return playlists[0].id
    return null
  }

  async function subirUnArchivoAudio(file, meta, playlistIdDestino = null) {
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

    const { data: inserted, error: errInsert } = await supabase
      .from('canciones')
      .insert({
        titulo: meta.titulo,
        artista: meta.artista,
        genero: meta.genero,
        portada_url,
        audio_url: urlAudioData.publicUrl,
        subido_por: usuario.id,
        activo: true
      })
      .select()
      .single()
    if (errInsert) throw errInsert

    if (playlistIdDestino && inserted?.id) {
      await supabase.from('playlist_canciones').insert({
        playlist_id: playlistIdDestino,
        cancion_id: inserted.id
      })
      setPlaylistCancionesMap((prev) => {
        const actuales = prev[playlistIdDestino] || []
        if (actuales.includes(inserted.id)) return prev
        return { ...prev, [playlistIdDestino]: [...actuales, inserted.id] }
      })
    }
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
        const playlistIdDestino = await resolverPlaylistDestinoId()
        for (let i = 0; i < archivosCarpeta.length; i++) {
          const f = archivosCarpeta[i]
          setProgresoSubida(`Subiendo ${i + 1} de ${archivosCarpeta.length}: ${f.name}`)
          const meta = parsearNombreArchivo(f.name, generoFinal)
          await subirUnArchivoAudio(f, meta, playlistIdDestino)
          exitos += 1
        }
        toast.success(
          playlistIdDestino
            ? `¡${exitos} canciones subidas y agregadas a la playlist!`
            : `¡${exitos} canciones subidas con género "${generoFinal}"!`
        )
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
      const playlistIdDestino = await resolverPlaylistDestinoId()
      await subirUnArchivoAudio(
        archivoAudio,
        {
          titulo: titulo.trim(),
          artista: (artista || 'Artista independiente').trim(),
          genero: generoFinal
        },
        playlistIdDestino
      )
      toast.success(
        playlistIdDestino
          ? '¡Canción subida y agregada a la playlist!'
          : '¡Canción subida a SuscriTech Música!'
      )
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

  const cancionesFavoritas = useMemo(
    () => canciones.filter((c) => idsFavoritosSet.has(c.id)),
    [canciones, favoritosIds]
  )

  const cancionesPlaylistActiva = useMemo(() => {
    if (!playlistActivaId) return []
    const ids = playlistCancionesMap[playlistActivaId] || []
    return ids.map((id) => canciones.find((c) => c.id === id)).filter(Boolean)
  }, [playlistActivaId, playlistCancionesMap, canciones])

  const playlistActivaObjeto = useMemo(
    () => playlists.find((p) => p.id === playlistActivaId) || null,
    [playlists, playlistActivaId]
  )

  const listaVisible = useMemo(() => {
    let base = canciones
    if (pestana === 'offline') base = offlineLista
    else if (pestana === 'recientes') base = recientesLista
    else if (pestana === 'favoritos') base = cancionesFavoritas
    else if (pestana === 'playlists') base = cancionesPlaylistActiva
    else base = catalogoFiltrado

    if (pestana === 'catalogo') return base
    const q = busqueda.trim().toLowerCase()
    if (!q) return base
    return base.filter(
      (c) =>
        String(c.titulo || '').toLowerCase().includes(q) ||
        String(c.artista || '').toLowerCase().includes(q) ||
        String(c.genero || '').toLowerCase().includes(q)
    )
  }, [
    pestana,
    canciones,
    offlineLista,
    recientesLista,
    cancionesFavoritas,
    cancionesPlaylistActiva,
    catalogoFiltrado,
    busqueda
  ])

  const playlistsConCancionActual = useMemo(() => {
    if (!cancionParaPlaylist?.id) return []
    return playlists.filter((pl) =>
      (playlistCancionesMap[pl.id] || []).includes(cancionParaPlaylist.id)
    )
  }, [cancionParaPlaylist, playlists, playlistCancionesMap])

  const restantesGratis = Math.max(0, LIMITE_GRATIS_CANCIONES - escuchadasGratisIds.length)

  function renderFilaCancion(cancion, colaOrigen, esOffline = false) {
    const esEsta = cancionActual?.id === cancion.id
    const estaSonando = esEsta && reproduciendo
    const estaPreparando = preparandoId === cancion.id
    const estaGuardadaOffline = idsOfflineSet.has(cancion.id)
    const esFav = idsFavoritosSet.has(cancion.id)
    const duracionTexto = formatearDuracion(cancion.duracion)
    const puedeBorrar =
      !cancion.esExterno &&
      usuario &&
      (!cancion.subido_por || cancion.subido_por === usuario.id)

    const bloqueadaPorLimite =
      !usuario &&
      !esOffline &&
      !estaGuardadaOffline &&
      !escuchadasGratisIds.includes(cancion.id) &&
      escuchadasGratisIds.length >= LIMITE_GRATIS_CANCIONES

    return (
      <div
        key={`${cancion.id}_${esOffline ? 'off' : 'on'}`}
        style={{
          position: 'relative',
          background: esEsta ? 'rgba(6, 182, 212, 0.1)' : '#0f1523',
          border: esEsta
            ? '1px solid rgba(6, 182, 212, 0.45)'
            : '1px solid #1e293b',
          borderRadius: 12,
          padding: '10px 14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            flex: 1,
            minWidth: 0
          }}
        >
          <button
            type="button"
            disabled={estaPreparando}
            onClick={() => handleClickReproducir(cancion, esOffline, colaOrigen)}
            style={{
              width: 40,
              height: 40,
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
              <Lock size={15} color="#94a3b8" />
            ) : estaPreparando ? (
              <span style={{ fontSize: 10, fontWeight: 800 }}>...</span>
            ) : estaSonando ? (
              <Pause size={16} />
            ) : (
              <Play size={16} style={{ marginLeft: 2 }} />
            )}
          </button>

          {cancion.portada_url ? (
            <img
              src={cancion.portada_url}
              alt={cancion.titulo}
              style={{
                width: 42,
                height: 42,
                borderRadius: 8,
                objectFit: 'cover',
                flexShrink: 0,
                border: '1px solid #1e293b'
              }}
            />
          ) : (
            <div
              style={{
                width: 42,
                height: 42,
                borderRadius: 8,
                background: 'rgba(124, 58, 237, 0.16)',
                border: '1px solid #1e293b',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0
              }}
            >
              <Disc3 size={18} color="#38bdf8" />
            </div>
          )}

          <div style={{ minWidth: 0 }}>
            <p
              style={{
                fontWeight: 700,
                fontSize: 14,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis'
              }}
            >
              {cancion.titulo}
            </p>
            <p
              style={{
                fontSize: 12,
                color: '#94a3b8',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis'
              }}
            >
              <span style={{ color: '#e2e8f0', fontWeight: 600 }}>
                {cancion.artista || 'Artista independiente'}
              </span>
              {!cancion.esExterno && cancion.genero && cancion.genero !== 'General' && (
                <>
                  {' · '}
                  <span style={{ color: '#38bdf8' }}>{cancion.genero}</span>
                </>
              )}
              {duracionTexto && (
                <>
                  {' · '}
                  <span style={{ color: '#a78bfa', fontWeight: 700 }}>{duracionTexto}</span>
                </>
              )}
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          {duracionTexto && (
            <span
              style={{
                fontSize: 11.5,
                fontWeight: 700,
                color: '#cbd5e1',
                padding: '3px 8px',
                borderRadius: 6,
                background: '#131b2e',
                border: '1px solid #1e293b'
              }}
            >
              {duracionTexto}
            </span>
          )}

          {estaGuardadaOffline && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                fontSize: 11,
                fontWeight: 700,
                color: '#34d399',
                padding: '4px 8px',
                borderRadius: 8,
                background: 'rgba(16, 185, 129, 0.12)'
              }}
            >
              <CheckCircle2 size={13} /> Offline
            </span>
          )}

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              setMenuAbiertoId((prev) => (prev === cancion.id ? null : cancion.id))
            }}
            aria-label="Más opciones"
            style={{
              width: 34,
              height: 34,
              borderRadius: 8,
              background: '#131b2e',
              border: '1px solid #1e293b',
              color: '#e2e8f0',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer'
            }}
          >
            <MoreVertical size={16} />
          </button>
        </div>

        {menuAbiertoId === cancion.id && (
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'absolute',
              right: 14,
              top: 52,
              zIndex: 240,
              width: 225,
              background: '#111827',
              border: '1px solid #334155',
              borderRadius: 12,
              padding: 6,
              boxShadow: '0 14px 30px rgba(0,0,0,0.6)',
              display: 'flex',
              flexDirection: 'column',
              gap: 2
            }}
          >
            <button
              type="button"
              onClick={() => handleAgregarACola(cancion)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '9px 10px',
                borderRadius: 8,
                background: 'transparent',
                border: 'none',
                color: '#f8fafc',
                fontSize: 12.5,
                textAlign: 'left',
                cursor: 'pointer'
              }}
            >
              <ListPlus size={15} color="#38bdf8" /> Agregar a la cola
            </button>

            {!cancion.esExterno && (
              <>
                <button
                  type="button"
                  onClick={() => handleToggleFavorito(cancion)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '9px 10px',
                    borderRadius: 8,
                    background: 'transparent',
                    border: 'none',
                    color: '#f8fafc',
                    fontSize: 12.5,
                    textAlign: 'left',
                    cursor: 'pointer'
                  }}
                >
                  <Heart
                    size={15}
                    color={esFav ? '#f43f5e' : '#94a3b8'}
                    fill={esFav ? '#f43f5e' : 'none'}
                  />
                  {esFav ? 'Quitar de favoritos' : 'Agregar a favoritos'}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMenuAbiertoId(null)
                    if (!usuario) {
                      setMostrarModalLogin(true)
                      return
                    }
                    setCancionParaPlaylist(cancion)
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '9px 10px',
                    borderRadius: 8,
                    background: 'transparent',
                    border: 'none',
                    color: '#f8fafc',
                    fontSize: 12.5,
                    textAlign: 'left',
                    cursor: 'pointer'
                  }}
                >
                  <ListMusic size={15} color="#a78bfa" /> Agregar a playlist
                </button>
              </>
            )}

            {!estaGuardadaOffline && (
              <button
                type="button"
                disabled={guardandoId === cancion.id}
                onClick={() => handleGuardarOffline(cancion)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '9px 10px',
                  borderRadius: 8,
                  background: 'transparent',
                  border: 'none',
                  color: '#34d399',
                  fontSize: 12.5,
                  textAlign: 'left',
                  cursor: 'pointer'
                }}
              >
                <Download size={15} />
                {guardandoId === cancion.id ? 'Guardando...' : 'Descargar sin internet'}
              </button>
            )}

            {esOffline && (
              <button
                type="button"
                onClick={() => {
                  setMenuAbiertoId(null)
                  handleQuitarOffline(cancion.id)
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '9px 10px',
                  borderRadius: 8,
                  background: 'transparent',
                  border: 'none',
                  color: '#f87171',
                  fontSize: 12.5,
                  textAlign: 'left',
                  cursor: 'pointer'
                }}
              >
                <Trash2 size={15} /> Quitar de sin internet
              </button>
            )}

            {puedeBorrar && (
              <button
                type="button"
                disabled={eliminandoId === cancion.id}
                onClick={() => handleEliminarCancionCatalogo(cancion)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '9px 10px',
                  borderRadius: 8,
                  background: 'transparent',
                  border: 'none',
                  color: '#f87171',
                  fontSize: 12.5,
                  textAlign: 'left',
                  cursor: 'pointer'
                }}
              >
                <Trash2 size={15} />
                {eliminandoId === cancion.id ? 'Eliminando...' : 'Eliminar canción'}
              </button>
            )}
          </div>
        )}
      </div>
    )
  }

  return (
    <div
      onClick={() => menuAbiertoId && setMenuAbiertoId(null)}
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
          background: 'rgba(7, 10, 18, 0.94)',
          backdropFilter: 'blur(14px)',
          borderBottom: '1px solid #1e293b',
          padding: '10px 16px'
        }}
      >
        <div
          style={{
            maxWidth: 1320,
            margin: '0 auto',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <Link
              to="/"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '8px 12px',
                borderRadius: 999,
                background: '#0f1523',
                border: '1px solid #1e293b',
                color: '#f8fafc',
                textDecoration: 'none',
                fontSize: 12,
                fontWeight: 700
              }}
            >
              <ArrowLeft size={14} /> Tienda
            </Link>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Music size={20} color="#06b6d4" />
              <span
                style={{
                  fontFamily: 'var(--fuente-display)',
                  fontWeight: 800,
                  fontSize: 17,
                  whiteSpace: 'nowrap'
                }}
              >
                SuscriTech Música
              </span>
            </div>

            <span
              title={
                servidorActivo
                  ? 'Tu servidor local está encendido y la búsqueda en vivo está activa'
                  : 'La búsqueda externa se activa automáticamente cuando tu laptop está encendida'
              }
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '5px 11px',
                borderRadius: 999,
                fontSize: 11.5,
                fontWeight: 700,
                background: servidorActivo
                  ? 'rgba(16, 185, 129, 0.14)'
                  : 'rgba(148, 163, 184, 0.12)',
                color: servidorActivo ? '#34d399' : '#94a3b8',
                border: servidorActivo
                  ? '1px solid rgba(16, 185, 129, 0.35)'
                  : '1px solid #334155'
              }}
            >
              <Laptop size={13} />
              {verificandoServidor
                ? 'Verificando laptop...'
                : servidorActivo
                ? 'Laptop encendida · Búsqueda activada'
                : 'Laptop apagada · Catálogo activo'}
            </span>
          </div>

          <form
            onSubmit={handleSubmitBuscador}
            style={{
              flex: '1 1 300px',
              maxWidth: 500,
              display: 'flex',
              alignItems: 'center',
              gap: 8
            }}
          >
            <div style={{ position: 'relative', flex: 1 }}>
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
                placeholder="Buscar por canción, cantante o género..."
                style={{
                  width: '100%',
                  padding: '10px 34px 10px 40px',
                  borderRadius: 999,
                  background: '#0f1523',
                  border: '1px solid #273549',
                  color: '#f8fafc',
                  fontSize: 13.5
                }}
              />
              {busqueda && (
                <button
                  type="button"
                  onClick={() => {
                    setBusqueda('')
                    setResultadosExternos([])
                  }}
                  style={{
                    position: 'absolute',
                    right: 10,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'none',
                    border: 'none',
                    color: '#94a3b8',
                    cursor: 'pointer'
                  }}
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <button
              type="submit"
              disabled={buscandoExternos}
              style={{
                padding: '10px 16px',
                borderRadius: 999,
                background: 'linear-gradient(135deg, #7c3aed, #06b6d4)',
                border: 'none',
                color: '#fff',
                fontSize: 12.5,
                fontWeight: 700,
                cursor: 'pointer',
                whiteSpace: 'nowrap'
              }}
            >
              {buscandoExternos ? 'Buscando...' : 'Buscar'}
            </button>
          </form>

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
                background: '#131b2e',
                border: '1px solid #334155',
                color: '#38bdf8',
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
                Ingresar
              </Link>
            )}
          </div>
        </div>
      </header>

      <div
        style={{
          maxWidth: 1320,
          margin: '0 auto',
          padding: '18px 16px',
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
          gap: 18,
          alignItems: 'start'
        }}
      >
        <aside
          style={{
            background: '#0f1523',
            border: '1px solid #1e293b',
            borderRadius: 16,
            padding: 14,
            maxWidth: 320
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 12
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Library size={18} color="#06b6d4" />
              <span style={{ fontWeight: 800, fontSize: 14 }}>Tu biblioteca</span>
            </div>
            <button
              type="button"
              onClick={() => {
                if (!usuario) {
                  setMostrarModalLogin(true)
                  return
                }
                setPestana('playlists')
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                padding: '5px 10px',
                borderRadius: 999,
                background: '#131b2e',
                border: '1px solid #273549',
                color: '#e2e8f0',
                fontSize: 11.5,
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              <Plus size={13} /> Crear
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {[
              {
                id: 'catalogo',
                label: 'Catálogo global',
                count: canciones.length,
                icon: <Music size={15} color="#38bdf8" />
              },
              {
                id: 'recientes',
                label: 'Recién escuchadas',
                count: recientesLista.length,
                icon: <Clock size={15} color="#a78bfa" />
              },
              {
                id: 'favoritos',
                label: 'Tus me gusta',
                count: cancionesFavoritas.length,
                icon: <Heart size={15} color="#f43f5e" />
              },
              {
                id: 'playlists',
                label: 'Playlists',
                count: playlists.length,
                icon: <ListMusic size={15} color="#c084fc" />
              },
              {
                id: 'offline',
                label: 'Sin internet',
                count: offlineLista.length,
                icon: <WifiOff size={15} color="#34d399" />
              }
            ].map((item) => {
              const activa = pestana === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setPestana(item.id)}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '9px 12px',
                    borderRadius: 10,
                    border: activa
                      ? '1px solid rgba(6, 182, 212, 0.45)'
                      : '1px solid transparent',
                    background: activa ? 'rgba(6, 182, 212, 0.14)' : 'transparent',
                    color: activa ? '#f8fafc' : '#cbd5e1',
                    fontSize: 13,
                    fontWeight: activa ? 700 : 500,
                    cursor: 'pointer'
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                    {item.icon} {item.label}
                  </span>
                  <span style={{ fontSize: 11.5, color: '#94a3b8' }}>{item.count}</span>
                </button>
              )
            })}
          </div>

          {playlists.length > 0 && (
            <div
              style={{
                marginTop: 14,
                paddingTop: 12,
                borderTop: '1px solid #1e293b',
                display: 'flex',
                flexDirection: 'column',
                gap: 5
              }}
            >
              <span style={{ fontSize: 11, fontWeight: 700, color: '#94a3b8' }}>
                MIS PLAYLISTS
              </span>
              {playlists.map((pl) => (
                <div
                  key={pl.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 4,
                    padding: '5px 8px',
                    borderRadius: 8,
                    background:
                      pestana === 'playlists' && playlistActivaId === pl.id
                        ? 'rgba(167, 139, 250, 0.16)'
                        : 'transparent'
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setPestana('playlists')
                      setPlaylistActivaId(pl.id)
                    }}
                    style={{
                      flex: 1,
                      background: 'none',
                      border: 'none',
                      color: '#e2e8f0',
                      fontSize: 12.5,
                      textAlign: 'left',
                      cursor: 'pointer',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      minWidth: 0
                    }}
                  >
                    <span
                      style={{
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis'
                      }}
                    >
                      {pl.nombre}
                    </span>
                    <span style={{ color: '#94a3b8', fontSize: 11.5, marginLeft: 6 }}>
                      {(playlistCancionesMap[pl.id] || []).length}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setPestana('playlists')
                      iniciarEdicionPlaylist(pl)
                    }}
                    title="Editar nombre"
                    style={{
                      background: 'none',
                      border: 'none',
                      color: '#94a3b8',
                      cursor: 'pointer',
                      padding: 4
                    }}
                  >
                    <Pencil size={12} />
                  </button>

                  <button
                    type="button"
                    disabled={eliminandoPlaylistId === pl.id}
                    onClick={() => handleEliminarPlaylist(pl)}
                    title="Eliminar playlist"
                    style={{
                      background: 'none',
                      border: 'none',
                      color: '#f87171',
                      cursor: 'pointer',
                      padding: 4
                    }}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </aside>

        <main style={{ gridColumn: 'span 3', minWidth: 0 }}>
          {!usuario && (
            <div
              style={{
                background:
                  'linear-gradient(135deg, rgba(124, 58, 237, 0.18), rgba(6, 182, 212, 0.14))',
                border: '1px solid rgba(56, 189, 248, 0.3)',
                borderRadius: 16,
                padding: '12px 16px',
                marginBottom: 16,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap'
              }}
            >
              <div>
                <p style={{ fontWeight: 700, fontSize: 13.5 }}>
                  Prueba gratuita: te quedan <b>{restantesGratis}</b> de{' '}
                  <b>{LIMITE_GRATIS_CANCIONES}</b> canciones gratis
                </p>
                <p style={{ fontSize: 12, color: '#cbd5e1', marginTop: 2 }}>
                  Crea una cuenta gratis para guardar en caché para todos, crear playlists y subir música.
                </p>
              </div>
              <Link
                to="/login"
                style={{
                  padding: '8px 14px',
                  borderRadius: 10,
                  background: '#06b6d4',
                  color: '#070a12',
                  fontWeight: 800,
                  fontSize: 12,
                  textDecoration: 'none'
                }}
              >
                Crear cuenta
              </Link>
            </div>
          )}

          {pestana === 'catalogo' && generosDisponibles.length > 1 && (
            <div
              style={{
                display: 'flex',
                gap: 7,
                marginBottom: 14,
                overflowX: 'auto',
                paddingBottom: 4
              }}
            >
              {generosDisponibles.map((gen) => {
                const activo = generoSeleccionado === gen
                return (
                  <button
                    key={gen}
                    type="button"
                    onClick={() => setGeneroSeleccionado(gen)}
                    style={{
                      padding: '6px 13px',
                      borderRadius: 999,
                      border: activo
                        ? '1.5px solid #06b6d4'
                        : '1px solid #1e293b',
                      background: activo ? 'rgba(6, 182, 212, 0.16)' : '#0f1523',
                      color: activo ? '#38bdf8' : '#cbd5e1',
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap'
                    }}
                  >
                    {gen}
                  </button>
                )
              })}
            </div>
          )}

          {pestana === 'playlists' && (
            <div
              style={{
                background: '#0f1523',
                border: '1px solid #1e293b',
                borderRadius: 16,
                padding: 16,
                marginBottom: 16,
                display: 'flex',
                flexDirection: 'column',
                gap: 14
              }}
            >
              <form
                onSubmit={handleCrearPlaylist}
                style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}
              >
                <input
                  value={nombreNuevaPlaylist}
                  onChange={(e) => setNombreNuevaPlaylist(e.target.value)}
                  placeholder="Nombre de tu nueva playlist..."
                  style={{
                    flex: 1,
                    minWidth: 200,
                    padding: '9px 13px',
                    borderRadius: 10,
                    background: '#070a12',
                    border: '1px solid #1e293b',
                    color: '#f8fafc',
                    fontSize: 13
                  }}
                />
                <button
                  type="submit"
                  disabled={creandoPlaylist}
                  className="btn-primary"
                  style={{ padding: '9px 14px', borderRadius: 10, fontSize: 12.5 }}
                >
                  <Plus size={15} /> {creandoPlaylist ? 'Creando...' : 'Crear playlist'}
                </button>
              </form>

              {playlists.length > 0 && (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {playlists.map((pl) => {
                    const activa = playlistActivaId === pl.id
                    return (
                      <button
                        key={pl.id}
                        type="button"
                        onClick={() => setPlaylistActivaId(pl.id)}
                        style={{
                          padding: '7px 13px',
                          borderRadius: 10,
                          border: activa
                            ? '1.5px solid #a78bfa'
                            : '1px solid #1e293b',
                          background: activa
                            ? 'rgba(167, 139, 250, 0.16)'
                            : '#131b2e',
                          color: activa ? '#ddd6fe' : '#cbd5e1',
                          fontSize: 12.5,
                          fontWeight: 700,
                          cursor: 'pointer'
                        }}
                      >
                        {pl.nombre} ({(playlistCancionesMap[pl.id] || []).length})
                      </button>
                    )
                  })}
                </div>
              )}

              {playlistActivaObjeto && (
                <div
                  style={{
                    paddingTop: 12,
                    borderTop: '1px solid #1e293b',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    flexWrap: 'wrap'
                  }}
                >
                  {editandoPlaylistId === playlistActivaObjeto.id ? (
                    <form
                      onSubmit={(e) =>
                        handleGuardarNombrePlaylist(e, playlistActivaObjeto.id)
                      }
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        flex: 1,
                        minWidth: 220
                      }}
                    >
                      <input
                        value={nombreEditPlaylist}
                        onChange={(e) => setNombreEditPlaylist(e.target.value)}
                        placeholder="Nuevo nombre de playlist..."
                        style={{
                          flex: 1,
                          padding: '8px 12px',
                          borderRadius: 8,
                          background: '#070a12',
                          border: '1px solid #38bdf8',
                          color: '#f8fafc',
                          fontSize: 13
                        }}
                      />
                      <button
                        type="submit"
                        disabled={guardandoPlaylistEdicion}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                          padding: '8px 12px',
                          borderRadius: 8,
                          background: '#06b6d4',
                          border: 'none',
                          color: '#070a12',
                          fontSize: 12,
                          fontWeight: 800,
                          cursor: 'pointer'
                        }}
                      >
                        <Check size={14} /> Guardar
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditandoPlaylistId(null)
                          setNombreEditPlaylist('')
                        }}
                        style={{
                          padding: '8px 10px',
                          borderRadius: 8,
                          background: '#1e293b',
                          border: 'none',
                          color: '#cbd5e1',
                          fontSize: 12,
                          fontWeight: 700,
                          cursor: 'pointer'
                        }}
                      >
                        Cancelar
                      </button>
                    </form>
                  ) : (
                    <>
                      <div>
                        <p style={{ fontSize: 14, fontWeight: 800 }}>
                          Playlist: {playlistActivaObjeto.nombre}
                        </p>
                        <p
                          style={{
                            fontSize: 12,
                            color: '#94a3b8',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6
                          }}
                        >
                          {(playlistCancionesMap[playlistActivaObjeto.id] || []).length}{' '}
                          canciones · Recomendación automática activa al terminar
                          {modoAutoRecomendacion && (
                            <span
                              style={{
                                color: '#a78bfa',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 3
                              }}
                            >
                              <Sparkles size={12} /> Reproduciendo sugeridas
                            </span>
                          )}
                        </p>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <button
                          type="button"
                          onClick={() => iniciarEdicionPlaylist(playlistActivaObjeto)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            padding: '7px 12px',
                            borderRadius: 8,
                            background: '#131b2e',
                            border: '1px solid #334155',
                            color: '#38bdf8',
                            fontSize: 12,
                            fontWeight: 700,
                            cursor: 'pointer'
                          }}
                        >
                          <Pencil size={13} /> Editar nombre
                        </button>

                        <button
                          type="button"
                          disabled={eliminandoPlaylistId === playlistActivaObjeto.id}
                          onClick={() => handleEliminarPlaylist(playlistActivaObjeto)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            padding: '7px 12px',
                            borderRadius: 8,
                            background: 'rgba(239, 68, 68, 0.14)',
                            border: '1px solid rgba(239, 68, 68, 0.35)',
                            color: '#f87171',
                            fontSize: 12,
                            fontWeight: 700,
                            cursor: 'pointer'
                          }}
                        >
                          <Trash2 size={13} />
                          {eliminandoPlaylistId === playlistActivaObjeto.id
                            ? 'Eliminando...'
                            : 'Eliminar playlist'}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {cargando ? (
            <div className="spinner" />
          ) : (
            <>
              {listaVisible.length === 0 ? (
                <div
                  style={{
                    background: '#0f1523',
                    border: '1px solid #1e293b',
                    borderRadius: 16,
                    padding: '32px 20px',
                    textAlign: 'center',
                    color: '#94a3b8',
                    marginBottom: 18
                  }}
                >
                  {pestana === 'recientes'
                    ? 'Aún no has reproducido canciones recientemente.'
                    : pestana === 'favoritos'
                    ? 'Aún no tienes canciones en favoritos.'
                    : pestana === 'playlists'
                    ? 'Esta playlist está vacía. Usa los tres puntitos (⋮) en cualquier canción para agregarla.'
                    : pestana === 'offline'
                    ? 'Aún no tienes canciones guardadas sin internet.'
                    : 'No hay canciones en el catálogo con ese filtro.'}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {listaVisible.map((cancion) =>
                    renderFilaCancion(
                      cancion,
                      listaVisible.map((item) => ({
                        ...item,
                        esOffline: pestana === 'offline'
                      })),
                      pestana === 'offline'
                    )
                  )}
                </div>
              )}

              {pestana === 'catalogo' && busqueda.trim() && servidorActivo && (
                <div style={{ marginTop: 24 }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      marginBottom: 10,
                      flexWrap: 'wrap'
                    }}
                  >
                    <h3 style={{ fontSize: 14.5, fontWeight: 800, color: '#e2e8f0' }}>
                      Resultados desde tu laptop (1 min o más)
                    </h3>
                    {resultadosExternos.length === 0 && !buscandoExternos && (
                      <button
                        type="button"
                        onClick={() => buscarExternos(busqueda)}
                        style={{
                          padding: '7px 12px',
                          borderRadius: 8,
                          background: '#131b2e',
                          border: '1px solid #334155',
                          color: '#38bdf8',
                          fontSize: 12,
                          fontWeight: 700,
                          cursor: 'pointer'
                        }}
                      >
                        Buscar en YouTube
                      </button>
                    )}
                  </div>

                  {buscandoExternos ? (
                    <div className="spinner" />
                  ) : resultadosExternos.length > 0 ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {resultadosExternos.map((item) =>
                        renderFilaCancion(item, resultadosExternos, false)
                      )}
                    </div>
                  ) : null}
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {cancionParaPlaylist && (
        <div
          onClick={() => setCancionParaPlaylist(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(3, 6, 14, 0.82)',
            zIndex: 330,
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
              maxWidth: 440,
              background: '#0f1523',
              border: '1px solid #1e293b',
              borderRadius: 18,
              padding: 22
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 10
              }}
            >
              <h3 style={{ fontSize: 16, fontWeight: 800 }}>
                Agregar &ldquo;{cancionParaPlaylist.titulo}&rdquo; a playlist
              </h3>
              <button
                type="button"
                onClick={() => setCancionParaPlaylist(null)}
                style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>

            {playlistsConCancionActual.length > 0 && (
              <p
                style={{
                  fontSize: 12,
                  color: '#38bdf8',
                  marginBottom: 12,
                  padding: '8px 10px',
                  borderRadius: 8,
                  background: 'rgba(6, 182, 212, 0.1)'
                }}
              >
                Ya está en:{' '}
                <b>{playlistsConCancionActual.map((p) => p.nombre).join(', ')}</b>
              </p>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 14 }}>
              {playlists.map((pl) => {
                const yaAgregada = (playlistCancionesMap[pl.id] || []).includes(
                  cancionParaPlaylist.id
                )
                return (
                  <button
                    key={pl.id}
                    type="button"
                    disabled={yaAgregada}
                    onClick={() =>
                      handleAgregarCancionAPlaylist(pl.id, cancionParaPlaylist.id)
                    }
                    style={{
                      padding: '10px 12px',
                      borderRadius: 10,
                      background: yaAgregada ? 'rgba(16, 185, 129, 0.12)' : '#131b2e',
                      border: yaAgregada
                        ? '1px solid rgba(16, 185, 129, 0.35)'
                        : '1px solid #1e293b',
                      color: yaAgregada ? '#34d399' : '#f8fafc',
                      textAlign: 'left',
                      fontSize: 13,
                      fontWeight: 700,
                      cursor: yaAgregada ? 'default' : 'pointer',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center'
                    }}
                  >
                    <span>{pl.nombre}</span>
                    <span style={{ fontSize: 11.5 }}>
                      {yaAgregada ? '✓ Ya agregada' : 'Agregar'}
                    </span>
                  </button>
                )
              })}
            </div>

            <form onSubmit={handleCrearPlaylist} style={{ display: 'flex', gap: 8 }}>
              <input
                value={nombreNuevaPlaylist}
                onChange={(e) => setNombreNuevaPlaylist(e.target.value)}
                placeholder="Nueva playlist..."
                style={{
                  flex: 1,
                  padding: '9px 12px',
                  borderRadius: 10,
                  background: '#070a12',
                  border: '1px solid #1e293b',
                  color: '#f8fafc',
                  fontSize: 13
                }}
              />
              <button
                type="submit"
                disabled={creandoPlaylist}
                className="btn-primary"
                style={{ padding: '9px 14px', borderRadius: 10, fontSize: 12.5 }}
              >
                Crear y agregar
              </button>
            </form>
          </div>
        </div>
      )}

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
            <h3
              style={{
                fontFamily: 'var(--fuente-display)',
                fontSize: 20,
                fontWeight: 800,
                marginBottom: 8
              }}
            >
              Desbloquea toda la música
            </h3>
            <p
              style={{
                fontSize: 13.5,
                color: '#cbd5e1',
                marginBottom: 20,
                lineHeight: 1.5
              }}
            >
              Ya escuchaste tus {LIMITE_GRATIS_CANCIONES} canciones gratuitas. Crea tu cuenta o inicia sesión para seguir reproduciendo, crear playlists y guardar sin internet.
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
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 14
              }}
            >
              <h3
                style={{
                  fontFamily: 'var(--fuente-display)',
                  fontSize: 18,
                  fontWeight: 800
                }}
              >
                Subir música a SuscriTech Música
              </h3>
              <button
                type="button"
                disabled={subiendo}
                onClick={() => setModalSubir(false)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#94a3b8',
                  cursor: 'pointer'
                }}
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
                  border:
                    modoSubida === 'carpeta'
                      ? '1.5px solid #06b6d4'
                      : '1px solid #1e293b',
                  background:
                    modoSubida === 'carpeta'
                      ? 'rgba(6, 182, 212, 0.14)'
                      : '#131b2e',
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
                  border:
                    modoSubida === 'archivo'
                      ? '1.5px solid #7c3aed'
                      : '1px solid #1e293b',
                  background:
                    modoSubida === 'archivo'
                      ? 'rgba(124, 58, 237, 0.16)'
                      : '#131b2e',
                  color: modoSubida === 'archivo' ? '#c4b5fd' : '#94a3b8',
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                <FileAudio size={15} /> Una canción
              </button>
            </div>

            <form
              onSubmit={handleSubirCancion}
              style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
            >
              <div>
                <label
                  style={{
                    fontSize: 12,
                    fontWeight: 600,
                    display: 'block',
                    marginBottom: 4
                  }}
                >
                  ¿Dónde quieres subirlo?
                </label>
                <select
                  value={destinoSubida}
                  onChange={(e) => setDestinoSubida(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    borderRadius: 10,
                    background: '#070a12',
                    border: '1px solid #273549',
                    color: '#f8fafc',
                    fontSize: 13
                  }}
                >
                  <option value="catalogo">Catálogo general (con género)</option>
                  <option value="playlist">Directo a una playlist (y visible para todos)</option>
                </select>
              </div>

              {destinoSubida === 'playlist' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {playlists.length > 0 && (
                    <div>
                      <label
                        style={{
                          fontSize: 12,
                          fontWeight: 600,
                          display: 'block',
                          marginBottom: 4
                        }}
                      >
                        Seleccionar playlist existente
                      </label>
                      <select
                        value={playlistDestinoId}
                        onChange={(e) => setPlaylistDestinoId(e.target.value)}
                        style={{
                          width: '100%',
                          padding: '9px 12px',
                          borderRadius: 10,
                          background: '#070a12',
                          border: '1px solid #273549',
                          color: '#f8fafc',
                          fontSize: 13
                        }}
                      >
                        {playlists.map((pl) => (
                          <option key={pl.id} value={pl.id}>
                            {pl.nombre}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div>
                    <label
                      style={{
                        fontSize: 12,
                        fontWeight: 600,
                        display: 'block',
                        marginBottom: 4
                      }}
                    >
                      {playlists.length > 0
                        ? 'O escribe el nombre de una nueva playlist'
                        : 'Nombre de la playlist *'}
                    </label>
                    <input
                      value={nuevaPlaylistSubida}
                      onChange={(e) => setNuevaPlaylistSubida(e.target.value)}
                      placeholder="Ej: Mix Paulo Londra"
                      required={playlists.length === 0}
                    />
                  </div>
                </div>
              ) : (
                <div>
                  <label
                    style={{
                      fontSize: 12,
                      fontWeight: 600,
                      display: 'block',
                      marginBottom: 4
                    }}
                  >
                    Género para{' '}
                    {modoSubida === 'carpeta'
                      ? 'todas las canciones de la carpeta'
                      : 'la canción'}{' '}
                    *
                  </label>
                  <input
                    value={genero}
                    onChange={(e) => setGenero(e.target.value)}
                    placeholder="Ej: Cumbia"
                    required
                  />
                </div>
              )}

              {modoSubida === 'carpeta' ? (
                <div>
                  <label
                    style={{
                      fontSize: 12,
                      fontWeight: 600,
                      display: 'block',
                      marginBottom: 4
                    }}
                  >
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
                    <p
                      style={{
                        fontSize: 12,
                        color: '#38bdf8',
                        marginTop: 6
                      }}
                    >
                      {archivosCarpeta.length} archivos de audio detectados.
                    </p>
                  )}
                </div>
              ) : (
                <>
                  <div>
                    <label
                      style={{
                        fontSize: 12,
                        fontWeight: 600,
                        display: 'block',
                        marginBottom: 4
                      }}
                    >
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
                    <label
                      style={{
                        fontSize: 12,
                        fontWeight: 600,
                        display: 'block',
                        marginBottom: 4
                      }}
                    >
                      Título *
                    </label>
                    <input
                      value={titulo}
                      onChange={(e) => setTitulo(e.target.value)}
                      placeholder="Ej: Chica Paranormal"
                      required
                    />
                  </div>

                  <div>
                    <label
                      style={{
                        fontSize: 12,
                        fontWeight: 600,
                        display: 'block',
                        marginBottom: 4
                      }}
                    >
                      Artista / Cantante
                    </label>
                    <input
                      value={artista}
                      onChange={(e) => setArtista(e.target.value)}
                      placeholder="Ej: Paulo Londra"
                    />
                  </div>
                </>
              )}

              <div>
                <label
                  style={{
                    fontSize: 12,
                    fontWeight: 600,
                    display: 'block',
                    marginBottom: 4
                  }}
                >
                  Portada (opcional)
                </label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) =>
                    setArchivoPortada(e.target.files?.[0] || null)
                  }
                />
              </div>

              {progresoSubida && (
                <p
                  style={{
                    fontSize: 12,
                    color: '#34d399',
                    fontWeight: 600
                  }}
                >
                  {progresoSubida}
                </p>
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
                  {subiendo
                    ? 'Subiendo...'
                    : modoSubida === 'carpeta'
                    ? 'Subir carpeta'
                    : 'Publicar canción'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
