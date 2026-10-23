import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import pb from '@/lib/pocketbase/client'
import type { RecordModel } from 'pocketbase'
import { countPendingClockIns } from '@/lib/offlineQueue'
import { drainOfflineQueue } from '@/services/pontoService'

export type AccessLevel = 'master' | 'intermediario' | 'basico' | 'totem'

interface AuthContextType {
  user: RecordModel | null
  token: string
  role: 'admin' | 'usuario'
  accessLevel: AccessLevel
  linkedFuncionarioId: string | null
  isMaster: boolean
  isIntermediario: boolean
  isBasico: boolean
  isTotem: boolean
  isAdmin: boolean
  canAccessAdmin: boolean
  canManageFuncionarios: boolean
  canViewHistorico: boolean
  canEditPontos: boolean
  canAccessTotemInternal: boolean
  isAuthenticated: boolean
  isLoading: boolean
  isOnline: boolean
  pendingCount: number
  refreshPendingCount: () => Promise<void>
  login: (email: string, pass: string) => Promise<void>
  loginWithTotemToken: (token: string) => Promise<RecordModel>
  logout: () => void
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<RecordModel | null>(pb.authStore.record)
  const [token, setToken] = useState<string>(pb.authStore.token)
  const [isLoading, setIsLoading] = useState(true)
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  )
  const [pendingCount, setPendingCount] = useState<number>(0)

  const refreshPendingCount = async () => {
    const c = await countPendingClockIns()
    setPendingCount(c)
  }

  useEffect(() => {
    // Listen to pocketbase auth changes
    const unsub = pb.authStore.onChange((newToken, newRecord) => {
      setToken(newToken)
      setUser(newRecord)
    })

    // Listen to network status
    const handleOnline = () => {
      setIsOnline(true)
      // Drain queue immediately
      drainOfflineQueue(() => {
        refreshPendingCount()
      }).then(() => refreshPendingCount())
    }

    const handleOffline = () => {
      setIsOnline(false)
    }

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)

    // Periodic sync interval (every 10s)
    const syncInterval = window.setInterval(() => {
      refreshPendingCount()
      if (navigator.onLine && pb.authStore.isValid) {
        drainOfflineQueue(() => {
          refreshPendingCount()
        }).then(() => refreshPendingCount())
      }
    }, 10000)

    refreshPendingCount()
    setIsLoading(false)

    return () => {
      unsub()
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      window.clearInterval(syncInterval)
    }
  }, [])

  const userEmail = (user?.email || '').toLowerCase()
  const rawRole = ((user as any)?.role || '').toLowerCase()

  // Compute 4 main user access levels:
  // - master: total access, includes admin panel, reports, manual edits, users/permissions
  // - intermediario: only view Historico and manage Funcionarios/Cadastros. No Admin, no edits.
  // - basico: only "Meu Ponto" (their own sheet, read-only).
  // - totem: exclusive kiosk mode directly to Totem screen without navigation
  let accessLevel: AccessLevel = 'basico'
  if (rawRole === 'master' || rawRole === 'admin' || userEmail === 'andre_scafuracf@hotmail.com') {
    accessLevel = 'master'
  } else if (rawRole === 'intermediario') {
    accessLevel = 'intermediario'
  } else if (rawRole === 'totem') {
    accessLevel = 'totem'
  } else {
    accessLevel = 'basico'
  }

  const linkedFuncionarioId: string | null = (user as any)?.funcionario_id || null

  const isMaster = accessLevel === 'master'
  const isIntermediario = accessLevel === 'intermediario'
  const isBasico = accessLevel === 'basico'
  const isTotem = accessLevel === 'totem'

  // Compatibility flags
  const isAdmin = isMaster
  const role: 'admin' | 'usuario' = isMaster ? 'admin' : 'usuario'

  // Specific permissions
  const canAccessAdmin = isMaster
  const canManageFuncionarios = isMaster || isIntermediario
  const canViewHistorico = isMaster || isIntermediario
  const canEditPontos = isMaster
  const canAccessTotemInternal = isMaster || isIntermediario || isTotem

  const login = async (email: string, pass: string) => {
    await pb.collection('users').authWithPassword(email, pass)
    setUser(pb.authStore.record)
    setToken(pb.authStore.token)
  }

  const loginWithTotemToken = async (totemToken: string): Promise<RecordModel> => {
    const res = await fetch(`${pb.baseUrl}/backend/v1/totem/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: totemToken.trim() }),
    })

    const data = await res.json().catch(() => ({}))
    if (!res.ok || !data.token || !data.record) {
      throw new Error(data.message || 'Link de totem inválido, inativo ou revogado.')
    }

    // Se o backend retornou metadados do totem (dispositivo), persistir no localStorage
    if (data.totem?.identificador) {
      try {
        localStorage.setItem('pontointel_device_origin', data.totem.identificador)
        if (data.totem.nome) {
          localStorage.setItem('pontointel_device_name', data.totem.nome)
        }
      } catch {
        /* intentionally ignored */
      }
    }

    // Salva o token JWT retornado no authStore do PocketBase (troca qualquer sessão anterior)
    pb.authStore.save(data.token, data.record)
    setUser(pb.authStore.record)
    setToken(pb.authStore.token)
    return data.record
  }

  const logout = () => {
    pb.authStore.clear()
    setUser(null)
    setToken('')
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        role,
        accessLevel,
        linkedFuncionarioId,
        isMaster,
        isIntermediario,
        isBasico,
        isTotem,
        isAdmin,
        canAccessAdmin,
        canManageFuncionarios,
        canViewHistorico,
        canEditPontos,
        canAccessTotemInternal,
        isAuthenticated: !!token && !!user,
        isLoading,
        isOnline,
        pendingCount,
        refreshPendingCount,
        login,
        loginWithTotemToken,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth deve ser usado dentro de um AuthProvider')
  }
  return context
}
