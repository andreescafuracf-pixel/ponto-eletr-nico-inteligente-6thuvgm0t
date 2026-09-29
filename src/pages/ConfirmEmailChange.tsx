import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams, Link } from 'react-router-dom'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/contexts/AuthContext'
import { Fingerprint, CheckCircle, AlertCircle, Loader2, ArrowRight } from 'lucide-react'

export default function ConfirmEmailChange() {
  const [searchParams] = useSearchParams()
  const token = searchParams.get('token') || ''
  const navigate = useNavigate()
  const { logout } = useAuth()

  const [status, setStatus] = useState<'confirming' | 'success' | 'error'>('confirming')
  const [message, setMessage] = useState('')

  useEffect(() => {
    if (!token) {
      setStatus('error')
      setMessage('Token de alteração de e-mail não informado.')
      return
    }

    pb.collection('users')
      .confirmEmailChange(token, '')
      .then(() => {
        setStatus('success')
        setMessage('E-mail alterado com sucesso! Faça login com seu novo e-mail.')
        logout()
        setTimeout(() => {
          navigate('/login')
        }, 3500)
      })
      .catch((err) => {
        console.error(err)
        setStatus('error')
        setMessage('Token de confirmação inválido ou expirado.')
      })
  }, [token, navigate, logout])

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-[#0F172A] via-[#132E35] to-[#0A4D4E] p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl p-8 border border-slate-200 text-center">
        <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-teal-600 text-white shadow-lg shadow-teal-700/30 mb-4">
          <Fingerprint className="w-8 h-8" />
        </div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Alteração de E-mail</h1>

        <div className="mt-6">
          {status === 'confirming' && (
            <div className="p-6 flex flex-col items-center justify-center gap-3">
              <Loader2 className="w-8 h-8 text-teal-600 animate-spin" />
              <p className="text-sm text-slate-600">Confirmando nova conta de e-mail...</p>
            </div>
          )}

          {status === 'success' && (
            <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-sm">
              <CheckCircle className="w-6 h-6 text-emerald-600 mx-auto mb-2" />
              <p className="font-semibold">{message}</p>
              <p className="text-xs text-emerald-700 mt-1">Redirecionando para login...</p>
              <Link
                to="/login"
                className="mt-4 inline-flex items-center justify-center gap-2 py-2 px-4 bg-teal-600 text-white rounded-lg text-xs font-semibold hover:bg-teal-700"
              >
                <span>Fazer login agora</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          )}

          {status === 'error' && (
            <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-sm">
              <AlertCircle className="w-6 h-6 text-rose-600 mx-auto mb-2" />
              <p className="font-semibold">Erro na alteração</p>
              <p className="text-xs text-rose-700 mt-1">{message}</p>
              <Link
                to="/login"
                className="mt-4 inline-flex items-center justify-center gap-2 py-2 px-4 bg-slate-900 text-white rounded-lg text-xs font-semibold hover:bg-slate-800"
              >
                <span>Voltar ao Login</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
