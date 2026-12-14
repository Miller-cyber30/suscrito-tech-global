import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export const LIMITE_GRATIS_CANCIONES = 5

export const useMusica = create(
  persist(
    (set, get) => ({
      cola: [],
      cancionActual: null,
      reproduciendo: false,
      escuchadasGratisIds: [], // IDs únicos reproducidos por visitantes sin cuenta
      mostrarModalLogin: false,
      esOfflineActual: false,

      setCola: (cola) => set({ cola }),
      setMostrarModalLogin: (mostrarModalLogin) => set({ mostrarModalLogin }),
      limpiarHistorialGratis: () => set({ escuchadasGratisIds: [] }),

      reproducirCancion: (cancion, { usuarioLogueado = false, esOffline = false, nuevaCola = null } = {}) => {
        if (!cancion) return
        const state = get()

        if (nuevaCola && Array.isArray(nuevaCola)) {
          set({ cola: nuevaCola })
        }

        // Si no tiene sesión y no es una canción ya guardada offline, aplica límite de 5 canciones
        if (!usuarioLogueado && !esOffline) {
          const yaEscuchada = state.escuchadasGratisIds.includes(cancion.id)
          if (!yaEscuchada && state.escuchadasGratisIds.length >= LIMITE_GRATIS_CANCIONES) {
            set({ reproduciendo: false, mostrarModalLogin: true })
            return false
          }
          if (!yaEscuchada) {
            set({ escuchadasGratisIds: [...state.escuchadasGratisIds, cancion.id] })
          }
        }

        set({
          cancionActual: cancion,
          reproduciendo: true,
          esOfflineActual: Boolean(esOffline),
          mostrarModalLogin: false
        })
        return true
      },

      togglePlay: () => {
        const { cancionActual, reproduciendo } = get()
        if (!cancionActual) return
        set({ reproduciendo: !reproduciendo })
      },

      setReproduciendo: (reproduciendo) => set({ reproduciendo }),

      siguienteCancion: (usuarioLogueado = false) => {
        const { cola, cancionActual, reproducirCancion } = get()
        if (!cola.length) return
        const idx = cola.findIndex((c) => c.id === cancionActual?.id)
        const siguiente = cola[(idx + 1) % cola.length]
        reproducirCancion(siguiente, {
          usuarioLogueado,
          esOffline: Boolean(siguiente?.esOffline)
        })
      },

      anteriorCancion: (usuarioLogueado = false) => {
        const { cola, cancionActual, reproducirCancion } = get()
        if (!cola.length) return
        const idx = cola.findIndex((c) => c.id === cancionActual?.id)
        const anterior = cola[(idx - 1 + cola.length) % cola.length]
        reproducirCancion(anterior, {
          usuarioLogueado,
          esOffline: Boolean(anterior?.esOffline)
        })
      }
    }),
    {
      name: 'suscritech-musica-state',
      partialize: (state) => ({
        escuchadasGratisIds: state.escuchadasGratisIds
      })
    }
  )
)
