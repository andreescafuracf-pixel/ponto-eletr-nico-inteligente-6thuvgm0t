import { useState, useEffect, type ReactNode } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth, type AccessLevel } from '@/contexts/AuthContext'
import { Loader2, ShieldAlert } from 'lucide-react'

interface ProtectedRouteProps {
  allowedRoles?: AccessLevel[]
  redirectTo?: string
  children?: ReactNode
}

export default function ProtectedRoute({
  allowedRoles,
  redirectTo,
  children,
}: ProtectedRouteProps = {}) {
  const { isAuthenticated, isLoading, accessLevel, loginWithTotemToken } = useAuth()
  const location = useLocation()
  const [checkingToken, setCheckingToken] = useState(false)

  const [tokenError, setTokenError] = useState<string | null>(null)

  // Suporte a token de totem direto em rota protegida (ex: /?token=... ou /totem?token=...)
  useEffect(() => {
    const searchParams = new URLSearchParams(location.search)
    const tokenParam = searchParams.get('token') || searchParams.get('k')
    if (tokenParam) {
      setCheckingToken(true)
      setTokenError(null)
      loginWithTotemToken(tokenParam)
        .then(() => {
          // Remove o token da URL da barra de endereços para não ficar exposto
          window.history.replaceState({}, '', location.pathname)
        })
        .catch((err: any) => {
          console.error('Falha ao autenticar totem via token:', err)
          setTokenError(err.message || 'Link de totem inválido, expirado ou revogado.')
        })
        .finally(() => {
          setCheckingToken(false)
        })
    }
  }, [location.search, location.pathname, loginWithTotemToken])

  // Se a URL contiver token de totem pendente de validação mas o effect ainda não setou checkingToken,
  // exibe o carregando imediatamente para evitar flash ou redirecionamento prematuro para /login
  const searchParams = new URLSearchParams(location.search)
  const hasPendingTotemToken =
    !isAuthenticated && !tokenError && !!(searchParams.get('token') || searchParams.get('k'))

  if (isLoading || checkingToken || hasPendingTotemToken) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0F172A]">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="w-8 h-8 text-teal-400 animate-spin" />
          <p className="text-xs text-slate-300 font-medium">Autenticando Terminal Totem...</p>
        </div>
      </div>
    )
  }

  // Se houve falha ao validar o token do totem, exibir tela clara de bloqueio com instrução (não redirecionar silenciosamente)
  if (tokenError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0F172A] p-4">
        <div className="max-w-md w-full bg-slate-900 border border-rose-900/60 rounded-3xl p-8 text-center shadow-2xl">
          <div className="w-14 h-14 rounded-2xl bg-rose-950 border border-rose-800 flex items-center justify-center text-rose-400 mx-auto mb-4">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <h2 className="text-lg font-bold text-white mb-2">Acesso ao Totem Negado</h2>
          <p className="text-xs text-rose-300 leading-relaxed mb-6">{tokenError}</p>
          <div className="space-y-2">
            <button
              onClick={() => {
                setTokenError(null)
                window.location.reload()
              }}
              className="w-full py-2.5 px-4 bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold rounded-xl transition-colors"
            >
              Tentar Novamente
            </button>
            <a
              href="/login"
              className="block w-full py-2.5 px-4 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold rounded-xl transition-colors"
            >
              Ir para Tela de Login
            </a>
          </div>
        </div>
      </div>
    )
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />
  }

  if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(accessLevel)) {
    if (redirectTo) {
      return <Navigate to={redirectTo} replace />
    }
    // Default redirects according to profile
    if (accessLevel === 'basico') {
      return <Navigate to="/meu-ponto" replace />
    }
    if (accessLevel === 'totem') {
      return <Navigate to="/" replace />
    }
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F5F7FA] p-4">
        <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 p-6 text-center shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto mb-3">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h2 className="text-base font-bold text-slate-900 mb-1">Acesso Restrito</h2>
          <p className="text-xs text-slate-500 mb-4">
            Seu perfil atual ({accessLevel}) não possui permissão para acessar esta área.
          </p>
          <a
            href="/"
            className="inline-block px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl"
          >
            Voltar ao Início
          </a>
        </div>
      </div>
    )
  }

  return children ? <>{children}</> : <Outlet />
}
