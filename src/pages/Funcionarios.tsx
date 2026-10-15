import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { Link } from 'react-router-dom'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/contexts/AuthContext'
import { useRealtime } from '@/hooks/use-realtime'
import type { Funcionario } from '@/types/ponto'
import { fetchAllFuncionarios } from '@/services/pontoService'
import { generateQrCanvas, downloadBadgePng, initQrious } from '@/lib/qrBadge'
import {
  Users,
  Search,
  UserPlus,
  Download,
  Power,
  PowerOff,
  Mail,
  Phone,
  X,
  AlertCircle,
  RefreshCw,
  Loader2,
} from 'lucide-react'

// Color hash for consistent vibrant avatars
function getAvatarColor(name: string): string {
  const colors = [
    'bg-teal-600 text-white',
    'bg-indigo-600 text-white',
    'bg-blue-600 text-white',
    'bg-emerald-600 text-white',
    'bg-amber-600 text-white',
    'bg-rose-600 text-white',
    'bg-violet-600 text-white',
  ]
  let hash = 0
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash)
  }
  return colors[Math.abs(hash) % colors.length]
}

export default function Funcionarios() {
  const { isAuthenticated, isLoading: authLoading, token, isMaster } = useAuth()
  const [funcionarios, setFuncionarios] = useState<Funcionario[]>([])
  const [loading, setLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [selectedFunc, setSelectedFunc] = useState<Funcionario | null>(null)
  const [totalBatidasCount, setTotalBatidasCount] = useState<number>(0)
  const [statusActionLoading, setStatusActionLoading] = useState(false)

  const detailQrCanvasRef = useRef<HTMLCanvasElement | null>(null)

  const loadFuncionarios = useCallback(async () => {
    // Only fetch if authenticated or when token is present
    if (!isAuthenticated && !token && !pb.authStore.isValid) {
      return
    }

    setLoading(true)
    setErrorMessage(null)

    try {
      const records = await fetchAllFuncionarios()
      setFuncionarios(records)
    } catch (err: any) {
      console.error('Erro ao carregar funcionários:', err)
      setErrorMessage(
        err?.message ||
          'Não foi possível carregar os colaboradores. Verifique sua conexão ou sessão.',
      )
    } finally {
      setLoading(false)
    }
  }, [isAuthenticated, token])

  // Initialize QR library once
  useEffect(() => {
    initQrious().catch(console.warn)
  }, [])

  // React to auth changes: only trigger when authentication is confirmed
  useEffect(() => {
    if (authLoading) return
    if (isAuthenticated || token || pb.authStore.isValid) {
      loadFuncionarios()
    } else {
      setLoading(false)
    }
  }, [isAuthenticated, authLoading, token, loadFuncionarios])

  // Realtime updates
  useRealtime<Funcionario>('funcionarios', () => {
    if (isAuthenticated || pb.authStore.isValid) {
      loadFuncionarios()
    }
  })

  // Filtered list
  const filteredFuncionarios = useMemo(() => {
    const q = search.toLowerCase().trim()
    if (!q) return funcionarios
    return funcionarios.filter(
      (f) =>
        f.nome.toLowerCase().includes(q) ||
        f.matricula.toLowerCase().includes(q) ||
        (f.cargo && f.cargo.toLowerCase().includes(q)) ||
        (f.setor && f.setor.toLowerCase().includes(q)),
    )
  }, [funcionarios, search])

  // Open Details Modal
  const handleOpenDetails = async (func: Funcionario) => {
    setSelectedFunc(func)
    try {
      const countRes = await pb.collection('ponto_logs').getList(1, 1, {
        filter: `funcionario_id = "${func.id}"`,
      })
      setTotalBatidasCount(countRes.totalItems)
    } catch {
      setTotalBatidasCount(0)
    }
  }

  // Render QR in modal when opened
  useEffect(() => {
    if (selectedFunc && detailQrCanvasRef.current) {
      generateQrCanvas(selectedFunc.qr_code, detailQrCanvasRef.current, 180)
    }
  }, [selectedFunc])

  // Toggle active status
  const handleToggleStatus = async (func: Funcionario) => {
    if (!isMaster) {
      alert(
        'Sem permissão para esta ação. Apenas o perfil Master pode desativar ou reativar colaboradores.',
      )
      return
    }

    const nextStatus = !func.ativo
    const confirmText = nextStatus
      ? `Deseja reativar o acesso de ${func.nome}?`
      : `Deseja desativar ${func.nome}? O funcionário não conseguirá registrar novos pontos.`

    if (!window.confirm(confirmText)) return

    setStatusActionLoading(true)
    try {
      await pb.collection('funcionarios').update(func.id, {
        ativo: nextStatus,
      })
      if (selectedFunc?.id === func.id) {
        setSelectedFunc({ ...selectedFunc, ativo: nextStatus })
      }
      await loadFuncionarios()
    } catch (err) {
      console.error(err)
      alert('Não foi possível alterar o status do funcionário.')
    } finally {
      setStatusActionLoading(false)
    }
  }

  // Download QR badge from modal
  const handleDownloadQr = () => {
    if (!selectedFunc || !detailQrCanvasRef.current) return
    downloadBadgePng(
      detailQrCanvasRef.current,
      selectedFunc.nome,
      selectedFunc.matricula,
      selectedFunc.cargo || '',
      selectedFunc.qr_code,
    )
  }

  return (
    <div className="flex-1 p-4 md:p-8 max-w-7xl mx-auto w-full space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <Users className="w-6 h-6 text-teal-600" />
            <span>Quadro de Funcionários</span>
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Gerenciamento de colaboradores, credenciais biométricas e crachás
          </p>
        </div>

        <Link
          to="/funcionarios/cadastrar"
          className="px-4 py-2.5 bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold rounded-xl flex items-center justify-center gap-2 shadow-md shadow-teal-600/20 btn-hover-scale"
        >
          <UserPlus className="w-4 h-4" />
          <span>Cadastrar Funcionário</span>
        </Link>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 shadow-sm flex flex-col md:flex-row gap-3 items-center justify-between">
        <div className="relative w-full md:w-96">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nome, matrícula, cargo ou setor..."
            className="w-full pl-10 pr-3.5 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#14B8A6]/40 focus:border-[#0D9488]"
          />
        </div>

        <div className="text-xs text-slate-500 font-medium">
          Total de colaboradores cadastrados:{' '}
          <span className="font-bold text-slate-800">{loading ? '...' : funcionarios.length}</span>
        </div>
      </div>

      {/* Error state with retry button */}
      {errorMessage && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-3 text-rose-800 text-xs shadow-sm">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-5 h-5 text-rose-600 flex-shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => loadFuncionarios()}
            className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-semibold flex items-center gap-1.5 shadow-sm transition-colors text-xs flex-shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Tentar Novamente</span>
          </button>
        </div>
      )}

      {/* DESKTOP TABLE (>=768px) */}
      <div className="hidden md:block bg-white rounded-2xl border border-[#E2E8F0] shadow-sm overflow-hidden">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase tracking-wider text-[11px]">
            <tr>
              <th className="py-3.5 px-4">Funcionário</th>
              <th className="py-3.5 px-4">Matrícula</th>
              <th className="py-3.5 px-4">Setor</th>
              <th className="py-3.5 px-4">Cargo</th>
              <th className="py-3.5 px-4">Data de Cadastro</th>
              <th className="py-3.5 px-4">Status</th>
              <th className="py-3.5 px-4 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              // Loading Skeleton (5 placeholder rows)
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={`skeleton-${i}`} className="animate-pulse">
                  <td className="py-3.5 px-4">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-full bg-slate-200" />
                      <div className="space-y-1.5">
                        <div className="w-32 h-3 bg-slate-200 rounded" />
                        <div className="w-24 h-2.5 bg-slate-100 rounded" />
                      </div>
                    </div>
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="w-16 h-3 bg-slate-200 rounded" />
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="w-20 h-5 bg-slate-100 rounded-full" />
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="w-28 h-3 bg-slate-200 rounded" />
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="w-20 h-3 bg-slate-100 rounded" />
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="w-16 h-5 bg-slate-200 rounded-full" />
                  </td>
                  <td className="py-3.5 px-4 text-right">
                    <div className="w-20 h-7 bg-slate-200 rounded-lg ml-auto" />
                  </td>
                </tr>
              ))
            ) : filteredFuncionarios.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-12 text-center text-slate-400">
                  {errorMessage
                    ? 'Erro ao carregar lista de funcionários.'
                    : 'Nenhum funcionário encontrado.'}
                </td>
              </tr>
            ) : (
              filteredFuncionarios.map((func) => {
                const colorClass = getAvatarColor(func.nome)
                const createdDate = func.created
                  ? new Date(func.created).toLocaleDateString('pt-BR')
                  : '--'

                return (
                  <tr
                    key={func.id}
                    className="hover:bg-[#F8FAFC] transition-colors cursor-pointer group"
                    onClick={() => handleOpenDetails(func)}
                  >
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-3">
                        <div
                          className={`w-9 h-9 rounded-full font-bold flex items-center justify-center flex-shrink-0 text-sm shadow-sm ${colorClass}`}
                        >
                          {func.nome.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <div className="font-bold text-slate-900 group-hover:text-teal-700 transition-colors">
                            {func.nome}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {func.email_corporativo || 'Sem e-mail'}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 font-mono font-semibold text-slate-700">
                      {func.matricula}
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                        {func.setor || 'Geral'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-slate-700 font-medium">{func.cargo || '—'}</td>
                    <td className="py-3.5 px-4 text-slate-500 tabular-nums">{createdDate}</td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                          func.ativo
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-rose-50 text-rose-700 border border-rose-200'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            func.ativo ? 'bg-emerald-500' : 'bg-rose-500'
                          }`}
                        />
                        <span>{func.ativo ? 'Ativo' : 'Inativo'}</span>
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          handleOpenDetails(func)
                        }}
                        className="px-3 py-1.5 bg-slate-100 hover:bg-teal-600 hover:text-white rounded-lg text-slate-700 font-semibold transition-colors text-xs"
                      >
                        Ver detalhes
                      </button>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      {/* MOBILE CARDS (<768px) */}
      <div className="md:hidden space-y-3">
        {loading ? (
          // Mobile skeleton
          Array.from({ length: 4 }).map((_, i) => (
            <div
              key={`mob-skel-${i}`}
              className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between gap-3 animate-pulse"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-slate-200" />
                <div className="space-y-1.5">
                  <div className="w-28 h-3.5 bg-slate-200 rounded" />
                  <div className="w-16 h-2.5 bg-slate-100 rounded" />
                </div>
              </div>
              <div className="w-12 h-5 bg-slate-100 rounded-full" />
            </div>
          ))
        ) : filteredFuncionarios.length === 0 ? (
          <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center text-slate-400 text-xs">
            {errorMessage
              ? 'Erro ao carregar lista de funcionários.'
              : 'Nenhum funcionário encontrado.'}
          </div>
        ) : (
          filteredFuncionarios.map((func) => {
            const colorClass = getAvatarColor(func.nome)
            return (
              <div
                key={func.id}
                onClick={() => handleOpenDetails(func)}
                className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between gap-3 active:bg-slate-50"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-10 h-10 rounded-full font-bold flex items-center justify-center text-sm flex-shrink-0 ${colorClass}`}
                  >
                    {func.nome.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900 text-sm truncate">{func.nome}</p>
                    <p className="text-xs text-slate-500 font-mono">{func.matricula}</p>
                    <p className="text-[11px] text-slate-400">
                      {func.cargo ? `${func.cargo} • ${func.setor}` : func.setor}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col items-end gap-1.5 flex-shrink-0">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      func.ativo
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-rose-50 text-rose-700 border border-rose-200'
                    }`}
                  >
                    {func.ativo ? 'Ativo' : 'Inativo'}
                  </span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      handleOpenDetails(func)
                    }}
                    className="text-[11px] font-semibold text-teal-600"
                  >
                    Detalhes →
                  </button>
                </div>
              </div>
            )
          })
        )}
      </div>

      {/* EMPLOYEE DETAILS MODAL */}
      {selectedFunc && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full max-h-[90vh] overflow-y-auto shadow-2xl border border-slate-200 p-6 md:p-8 animate-slide-up-success">
            {/* Modal Header */}
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div
                  className={`w-12 h-12 rounded-full font-bold flex items-center justify-center text-lg ${getAvatarColor(
                    selectedFunc.nome,
                  )}`}
                >
                  {selectedFunc.nome.charAt(0).toUpperCase()}
                </div>
                <div>
                  <h3 className="font-bold text-lg text-slate-900">{selectedFunc.nome}</h3>
                  <p className="text-xs text-slate-500 font-mono">
                    Matrícula: {selectedFunc.matricula}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setSelectedFunc(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Info Grid */}
            <div className="py-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                  <span className="text-[10px] text-slate-400 uppercase font-semibold block">
                    Cargo
                  </span>
                  <span className="font-bold text-slate-800 text-sm">
                    {selectedFunc.cargo || 'Não informado'}
                  </span>
                </div>
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                  <span className="text-[10px] text-slate-400 uppercase font-semibold block">
                    Setor
                  </span>
                  <span className="font-bold text-slate-800 text-sm">
                    {selectedFunc.setor || 'Geral'}
                  </span>
                </div>
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                  <span className="text-[10px] text-slate-400 uppercase font-semibold block">
                    Total de Batidas
                  </span>
                  <span className="font-bold text-teal-700 text-base">
                    {totalBatidasCount} registro{totalBatidasCount === 1 ? '' : 's'}
                  </span>
                </div>
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                  <span className="text-[10px] text-slate-400 uppercase font-semibold block">
                    Situação Atual
                  </span>
                  <span
                    className={`font-bold text-sm ${
                      selectedFunc.ativo ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  >
                    {selectedFunc.ativo ? 'Colaborador Ativo' : 'Acesso Desativado'}
                  </span>
                </div>
              </div>

              {selectedFunc.email_corporativo && (
                <div className="flex items-center gap-2 p-2.5 bg-slate-50 rounded-xl text-slate-700">
                  <Mail className="w-4 h-4 text-slate-400" />
                  <span>{selectedFunc.email_corporativo}</span>
                </div>
              )}

              {selectedFunc.telefone && (
                <div className="flex items-center gap-2 p-2.5 bg-slate-50 rounded-xl text-slate-700">
                  <Phone className="w-4 h-4 text-slate-400" />
                  <span>{selectedFunc.telefone}</span>
                </div>
              )}
            </div>

            {/* Crachá QR Preview */}
            <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 flex flex-col items-center justify-center my-2">
              <canvas ref={detailQrCanvasRef} className="rounded-lg shadow-sm" />
              <span className="mt-2 text-xs font-mono font-bold text-slate-800">
                {selectedFunc.qr_code}
              </span>
              <p className="text-[10px] text-slate-400 mt-0.5">
                Código impresso no crachá corporativo
              </p>
            </div>

            {/* Actions */}
            <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row gap-2">
              <button
                onClick={handleDownloadQr}
                className="flex-1 py-2.5 px-4 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold btn-hover-scale flex items-center justify-center gap-2"
              >
                <Download className="w-4 h-4 text-teal-400" />
                <span>Baixar Crachá PNG</span>
              </button>

              <button
                onClick={() => handleToggleStatus(selectedFunc)}
                disabled={statusActionLoading}
                className={`py-2.5 px-4 rounded-xl text-xs font-semibold border flex items-center justify-center gap-2 transition-colors ${
                  selectedFunc.ativo
                    ? 'border-rose-200 text-rose-700 bg-rose-50 hover:bg-rose-100'
                    : 'border-emerald-200 text-emerald-700 bg-emerald-50 hover:bg-emerald-100'
                }`}
              >
                {selectedFunc.ativo ? (
                  <>
                    <PowerOff className="w-4 h-4" />
                    <span>Desativar</span>
                  </>
                ) : (
                  <>
                    <Power className="w-4 h-4" />
                    <span>Reativar</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
