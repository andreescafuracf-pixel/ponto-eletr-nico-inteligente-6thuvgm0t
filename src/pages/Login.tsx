import { useState, useEffect, type FormEvent } from 'react'
import { useNavigate, Link, useSearchParams, useParams } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import pb from '@/lib/pocketbase/client'
import { Fingerprint, Lock, Mail, ArrowRight, Loader2, AlertCircle } from 'lucide-react'

export default function Login() {
  const { login, loginWithTotemToken } = useAuth()
  const navigate = useNavigate()
  const params = useParams<{ token?: string }>()
  const [searchParams] = useSearchParams()
  const perfilParam = searchParams.get('perfil')
  const tokenParam = params.token || searchParams.get('token') || searchParams.get('k')

  const [email, setEmail] = useState('andre_scafuracf@hotmail.com')
  const [password, setPassword] = useState('Skip@Pass')
  const [error, setError] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [autoLoggingIn, setAutoLoggingIn] = useState(false)

  // Se veio com token na rota ou query (/totem/:token, /totem?token=..., /login?token=...), fazer auto-login imediato
  useEffect(() => {
    if (tokenParam) {
      setAutoLoggingIn(true)
      setIsLoading(true)
      setError('')
      loginWithTotemToken(tokenParam)
        .then(() => {
          // Entra direto no modo totem (rota /)
          navigate('/', { replace: true })
        })
        .catch((err: any) => {
          console.error('Falha no auto-login do totem:', err)
          setError(err.message || 'Link de acesso do totem inválido ou revogado.')
          setAutoLoggingIn(false)
          setIsLoading(false)
        })
      return
    }

    if (perfilParam === 'totem' && email === 'andre_scafuracf@hotmail.com') {
      setEmail('totem@pontointel.com.br')
    }
  }, [tokenParam, perfilParam, loginWithTotemToken, navigate])

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setIsLoading(true)

    try {
      await login(email, password)
      // Redireciona com base no perfil do usuário logado
      const rawUserRole = ((pb.authStore.record as any)?.role || '').toLowerCase()
      const rawEmail = (pb.authStore.record?.email || '').toLowerCase()

      if (rawUserRole === 'basico' && rawEmail !== 'andre_scafuracf@hotmail.com') {
        navigate('/meu-ponto')
      } else {
        // master, intermediario ou totem vão para a tela inicial (Totem)
        navigate('/')
      }
    } catch (err: unknown) {
      console.error(err)
      setError('E-mail ou senha inválidos. Por favor, tente novamente.')
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-[#0F172A] via-[#132E35] to-[#0A4D4E] p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl p-8 border border-slate-200">
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-teal-600 text-white shadow-lg shadow-teal-700/30 mb-4">
            <Fingerprint className="w-8 h-8" />
          </div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">PontoIntel</h1>
          <p className="text-xs uppercase font-semibold text-teal-600 tracking-[0.2em] mt-1">
            Ponto Eletrônico Inteligente
          </p>
          <p className="text-sm text-slate-500 mt-2">
            Acesse o terminal e painel de gestão corporativa
          </p>
        </div>

        {autoLoggingIn && (
          <div className="mb-6 p-4 bg-teal-50 border border-teal-200 rounded-xl text-teal-800 text-xs flex items-center gap-3">
            <Loader2 className="w-5 h-5 text-teal-600 animate-spin flex-shrink-0" />
            <div>
              <p className="font-bold">Autenticando Terminal Totem...</p>
              <p className="text-[11px] text-teal-600">
                Entrando diretamente no modo quiosque sem necessidade de login manual.
              </p>
            </div>
          </div>
        )}

        {error && (
          <div className="mb-6 p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-xs flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              E-mail corporativo
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                <Mail className="w-4 h-4" />
              </div>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="seu.email@empresa.com.br"
                className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#14B8A6]/40 focus:border-[#0D9488] transition-all"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-semibold text-slate-700">Senha de acesso</label>
              <Link
                to="/forgot-password"
                className="text-xs text-teal-600 hover:text-teal-700 font-medium"
              >
                Esqueceu a senha?
              </Link>
            </div>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                <Lock className="w-4 h-4" />
              </div>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#14B8A6]/40 focus:border-[#0D9488] transition-all"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className="w-full mt-2 py-3 px-4 bg-teal-600 hover:bg-teal-700 active:bg-teal-800 text-white font-semibold rounded-xl shadow-md shadow-teal-600/20 btn-hover-scale flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {isLoading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Entrando...</span>
              </>
            ) : (
              <>
                <span>Entrar no Sistema</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-slate-100 text-center">
          <p className="text-xs text-slate-500">
            Ainda não tem uma conta?{' '}
            <Link to="/signup" className="text-teal-600 font-semibold hover:underline">
              Criar conta
            </Link>
          </p>
        </div>
      </div>
    </div>
  )
}
