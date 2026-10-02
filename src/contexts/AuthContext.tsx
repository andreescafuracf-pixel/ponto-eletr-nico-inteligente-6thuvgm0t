import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import pb from '@/lib/pocketbase/client'
import type { RecordModel } from 'pocketbase'
import { countPendingClockIns } from '@/lib/offlineQueue'
import { drainOfflineQueue } from '@/services/pontoService'

interface AuthContextType {
  user: RecordModel | null
  token: string
  role: 'admin' | 'usuario'
  isAdmin: boolean
  isAuthenticated: boolean
  isLoading: boolean
  isOnline: boolean
  pendingCount: number
  refreshPendingCount: () => Promise<void>
  login: (email: string, pass: string) => Promise<void>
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
  const rawRole = (user as any)?.role
  // A user is admin if role is explicitly 'admin' or if email matches demo admin andre_scafuracf@hotmail.com
  const isAdmin = rawRole === 'admin' || userEmail === 'andre_scafuracf@hotmail.com'
  const role: 'admin' | 'usuario' = isAdmin ? 'admin' : 'usuario'

  const login = async (email: string, pass: string) => {
    await pb.collection('users').authWithPassword(email, pass)
    setUser(pb.authStore.record)
    setToken(pb.authStore.token)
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
        isAdmin,
        isAuthenticated: !!token && !!user,
        isLoading,
        isOnline,
        pendingCount,
        refreshPendingCount,
        login,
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
