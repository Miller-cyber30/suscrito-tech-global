import { useEffect, useRef, useState } from 'react'
import { Play, Pause, SkipBack, SkipForward, WifiOff, Volume2, X } from 'lucide-react'
import { useMusica } from '../store/musica'
import { useAuth } from '../store'

function formatearTiempo(seg) {
  if (!seg || isNaN(seg) || !isFinite(seg)) return '0:00'
  const total = Math.floor(seg)
  const m = Math.floor(total / 60)
  const s = String(total % 60).padStart(2, '0')
  return `${m}:${s}`
}

export default function ReproductorGlobal() {
  const audioRef = useRef(null)
  const blobUrlRef = useRef(null)

  const { usuario } = useAuth()
  const {
    cancionActual,
    reproduciendo,
    esOfflineActual,
    togglePlay,
    setReproduciendo,
    siguienteCancion,
    anteriorCancion
  } = useMusica()

  const [tiempoActual, setTiempoActual] = useState(0)
  const [duracion, setDuracion] = useState(0)
  const [oculto, setOculto] = useState(false)

  // Cargar fuente de audio (Blob offline o URL de streaming)
  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return

    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current)
      blobUrlRef.current = null
    }

    if (!cancionActual) {
      audio.removeAttribute('src')
      audio.load()
      setTiempoActual(0)
      setDuracion(0)
      return
    }

    setOculto(false)

    if (cancionActual.blob instanceof Blob) {
      const url = URL.createObjectURL(cancionActual.blob)
      blobUrlRef.current = url
      audio.src = url
    } else if (cancionActual.audio_url) {
      audio.src = cancionActual.audio_url
    }

    audio.load()
    if (reproduciendo) {
      audio.play().catch(() => setReproduciendo(false))
    }
  }, [cancionActual?.id, cancionActual?.audio_url, cancionActual?.blob])

  // Sincronizar Play / Pause
  useEffect(() => {
    const audio = audioRef.current
    if (!audio || !cancionActual) return

    if (reproduciendo) {
      audio.play().catch(() => setReproduciendo(false))
    } else {
      audio.pause()
    }
  }, [reproduciendo, cancionActual])

  // Controles en pantalla bloqueada / barra de notificaciones del celular (Media Session API)
  useEffect(() => {
    if (!('mediaSession' in navigator) || !cancionActual) return

    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: cancionActual.titulo || 'Canción',
        artist: cancionActual.artista || 'SuscriTech Música',
        album: cancionActual.genero || 'SuscriTech Global',
        artwork: cancionActual.portada_url
          ? [
              { src: cancionActual.portada_url, sizes: '96x96', type: 'image/jpeg' },
              { src: cancionActual.portada_url, sizes: '192x192', type: 'image/jpeg' },
              { src: cancionActual.portada_url, sizes: '512x512', type: 'image/jpeg' }
            ]
          : []
      })

      navigator.mediaSession.playbackState = reproduciendo ? 'playing' : 'paused'

      navigator.mediaSession.setActionHandler('play', () => setReproduciendo(true))
      navigator.mediaSession.setActionHandler('pause', () => setReproduciendo(false))
      navigator.mediaSession.setActionHandler('previoustrack', () => anteriorCancion(Boolean(usuario)))
      navigator.mediaSession.setActionHandler('nexttrack', () => siguienteCancion(Boolean(usuario)))
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        if (audioRef.current && typeof details.seekTime === 'number') {
          audioRef.current.currentTime = details.seekTime
          setTiempoActual(details.seekTime)
        }
      })
    } catch (_) {}
  }, [cancionActual, reproduciendo, usuario])

  useEffect(() => {
    return () => {
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current)
      }
    }
  }, [])

  function handleSeek(e) {
    const nuevoTiempo = Number(e.target.value)
    if (audioRef.current) {
      audioRef.current.currentTime = nuevoTiempo
    }
    setTiempoActual(nuevoTiempo)
  }

  return (
    <>
      <audio
        ref={audioRef}
        preload="metadata"
        onTimeUpdate={() => setTiempoActual(audioRef.current?.currentTime || 0)}
        onLoadedMetadata={() => setDuracion(audioRef.current?.duration || 0)}
        onEnded={() => siguienteCancion(Boolean(usuario))}
        onPause={() => {
          if (audioRef.current && audioRef.current.paused && !audioRef.current.ended) {
            setReproduciendo(false)
          }
        }}
        onPlay={() => setReproduciendo(true)}
      />

      {cancionActual && !oculto && (
        <div
          style={{
            position: 'fixed',
            bottom: 12,
            left: '50%',
            transform: 'translateX(-50%)',
            width: 'calc(100% - 24px)',
            maxWidth: 960,
            background: 'rgba(11, 16, 29, 0.96)',
            backdropFilter: 'blur(16px)',
            border: '1px solid rgba(6, 182, 212, 0.35)',
            borderRadius: 18,
            padding: '10px 16px',
            zIndex: 250,
            boxShadow: '0 16px 40px rgba(0, 0, 0, 0.65)',
            color: '#f8fafc'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div
              style={{
                width: 46,
                height: 46,
                borderRadius: 10,
                overflow: 'hidden',
                background: '#131b2e',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0
              }}
            >
              {cancionActual.portada_url ? (
                <img
                  src={cancionActual.portada_url}
                  alt={cancionActual.titulo}
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
              ) : (
                <Volume2 size={20} color="#06b6d4" />
              )}
            </div>

            <div style={{ flex: 1, minWidth: 140 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <p style={{ fontWeight: 700, fontSize: 13.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {cancionActual.titulo}
                </p>
                {esOfflineActual && (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      fontSize: 10.5,
                      fontWeight: 700,
                      padding: '2px 8px',
                      borderRadius: 999,
                      background: 'rgba(16, 185, 129, 0.16)',
                      color: '#34d399',
                      border: '1px solid rgba(16, 185, 129, 0.35)',
                      flexShrink: 0
                    }}
                  >
                    <WifiOff size={11} /> Sin internet
                  </span>
                )}
              </div>
              <p style={{ fontSize: 12, color: '#94a3b8' }}>
                {cancionActual.artista || 'Artista independiente'}
              </p>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button
                type="button"
                onClick={() => anteriorCancion(Boolean(usuario))}
                title="Anterior"
                style={{
                  background: '#131b2e',
                  border: '1px solid #1e293b',
                  color: '#f8fafc',
                  width: 34,
                  height: 34,
                  borderRadius: '50%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer'
                }}
              >
                <SkipBack size={15} />
              </button>

              <button
                type="button"
                onClick={togglePlay}
                title={reproduciendo ? 'Pausar' : 'Reproducir'}
                style={{
                  background: 'linear-gradient(135deg, #7c3aed, #06b6d4)',
                  border: 'none',
                  color: '#fff',
                  width: 40,
                  height: 40,
                  borderRadius: '50%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  boxShadow: '0 6px 16px rgba(6, 182, 212, 0.35)'
                }}
              >
                {reproduciendo ? <Pause size={18} /> : <Play size={18} style={{ marginLeft: 2 }} />}
              </button>

              <button
                type="button"
                onClick={() => siguienteCancion(Boolean(usuario))}
                title="Siguiente"
                style={{
                  background: '#131b2e',
                  border: '1px solid #1e293b',
                  color: '#f8fafc',
                  width: 34,
                  height: 34,
                  borderRadius: '50%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer'
                }}
              >
                <SkipForward size={15} />
              </button>

              <button
                type="button"
                onClick={() => {
                  setReproduciendo(false)
                  setOculto(true)
                }}
                title="Ocultar reproductor"
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#64748b',
                  cursor: 'pointer',
                  padding: 4
                }}
              >
                <X size={16} />
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
            <span style={{ fontSize: 11, color: '#94a3b8', fontVariantNumeric: 'tabular-nums' }}>
              {formatearTiempo(tiempoActual)}
            </span>
            <input
              type="range"
              min={0}
              max={duracion || 0}
              step={0.1}
              value={Math.min(tiempoActual, duracion || 0)}
              onChange={handleSeek}
              style={{ flex: 1, accentColor: '#06b6d4', cursor: 'pointer', height: 4 }}
            />
            <span style={{ fontSize: 11, color: '#94a3b8', fontVariantNumeric: 'tabular-nums' }}>
              {formatearTiempo(duracion)}
            </span>
          </div>
        </div>
      )}
    </>
  )
}
