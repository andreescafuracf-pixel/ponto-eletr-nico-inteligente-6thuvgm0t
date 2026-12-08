/**
 * TotemPublico - Modo Quiosque sem login via Link Exclusivo
 * Acessado por /totem/:token ou /totem?k=token
 *
 * Opera SOMENTE por leitura de QR Code / crachá: chime sonoro, card do tipo de
 * batida, anti-duplicata e modo quiosque, sem menus de navegação e sem permissão
 * de navegar para outras telas do sistema. Sem leitura facial e sem prova de vida.
 */
import { useEffect, useRef, useState, useCallback } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import pb from '@/lib/pocketbase/client'
import type { Funcionario, PontoLog, PontoTipo, TotemDevice } from '@/types/ponto'
import { initQrScanner, isQrScannerReady } from '@/lib/qrEngine'
import { initQrious } from '@/lib/qrBadge'
import { playSuccessChime, playErrorTone } from '@/lib/audioFeedback'
import { extractDateYMD, extractTimeHHMM, getTodayYMD } from '@/lib/dateUtils'
import { inferNextTipo, getTipoMeta } from '@/lib/pontoCalculo'
import { getCurrentCoordinates, registrarPontoDirect } from '@/services/pontoService'
import { isFuncionarioAtivo } from '@/services/funcionarioUtils'
import {
  QrCode,
  CheckCircle2,
  AlertCircle,
  Clock,
  Wifi,
  WifiOff,
  Sparkles,
  RefreshCw,
  ScanLine,
  ShieldCheck,
  Building2,
  Camera as CameraIcon,
} from 'lucide-react'

/**
 * Extrai o identificador do crachá a partir do payload lido pelo leitor.
 * Aceita: texto puro (código do crachá / matrícula), JSON com qr_code,
 * matricula ou id, e URLs com ?crachá=... / ?qr=...
 */
function extrairIdentificadorCracha(raw: string): string {
  const text = String(raw || '').trim()
  if (!text) return ''

  // JSON payload (ex.: {"tipo":"ponto","qr_code":"PI-XXXX"})
  if (text.startsWith('{')) {
    try {
      const obj = JSON.parse(text)
      const candidates = [obj?.qr_code, obj?.cracha, obj?.badge, obj?.matricula, obj?.id]
      for (const c of candidates) {
        if (typeof c === 'string' && c.trim()) return c.trim()
        if (typeof c === 'number' && !Number.isNaN(c)) return String(c)
      }
      return ''
    } catch {
      // JSON malformado — cai no tratamento de texto puro abaixo
    }
  }

  // URL com parâmetro (ex.: https://app/totem?crachá=PI-XXXX)
  if (text.includes('=')) {
    try {
      const url = new URL(text, 'https://pontointel.local')
      for (const key of ['qr_code', 'cracha', 'badge', 'matricula', 'k', 'token']) {
        const v = url.searchParams.get(key)
        if (v && v.trim()) return v.trim()
      }
    } catch {
      // não é URL válida — usa o texto integral
    }
  }

  return text
}

/** Encontra o funcionário dono de um payload de crachá lido. */
function encontrarFuncionarioPorCracha(
  funcionarios: Funcionario[],
  identificador: string,
): Funcionario | null {
  if (!identificador) return null
  const id = identificador.trim().toLowerCase()

  return (
    funcionarios.find((f) => f.qr_code && f.qr_code.trim().toLowerCase() === id) ||
    funcionarios.find((f) => f.matricula && f.matricula.trim().toLowerCase() === id) ||
    funcionarios.find((f) => f.id.toLowerCase() === id) ||
    null
  )
}

export default function TotemPublico() {
  const { token: routeToken } = useParams<{ token?: string }>()
  const [searchParams] = useSearchParams()
  const token = routeToken || searchParams.get('k') || searchParams.get('token') || ''

  const [loadingTotem, setLoadingTotem] = useState(true)
  const [totemValid, setTotemValid] = useState<boolean | null>(null)
  const [totemError, setTotemError] = useState<string>('')
  const [totemData, setTotemData] = useState<TotemDevice | null>(null)
  const [funcionarios, setFuncionarios] = useState<Funcionario[]>([])
  const [recentLogs, setRecentLogs] = useState<PontoLog[]>([])

  // Camera State
  const [currentTime, setCurrentTime] = useState(new Date())
  const [cameraActive, setCameraActive] = useState(false)
  const [cameraError, setCameraError] = useState('')
  const [cameraFacingMode, setCameraFacingMode] = useState<'user' | 'environment'>('user')
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  )

  // Scan Session State
  const [isScanningActive, setIsScanningActive] = useState(false)
  const [sessionSecondsLeft, setSessionSecondsLeft] = useState(0)
  const [timeoutNotice, setTimeoutNotice] = useState(false)

  // Feedback State
  const [qrDetected, setQrDetected] = useState(false)
  const [successInfo, setSuccessInfo] = useState<{
    nome: string
    matricula: string
    hora: string
    tipoPonto: PontoTipo
    offline?: boolean
  } | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  // Refs
  const videoRef = useRef<HTMLVideoElement>(null)
  const scanSessionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const scanCountdownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const processingLockRef = useRef(false)
  const isScanningActiveRef = useRef(false)
  const restartTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const cameraFacingRef = useRef<'user' | 'environment'>('user')

  // Clock
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])

  // Online status
  useEffect(() => {
    const handleOnline = () => setIsOnline(true)
    const handleOffline = () => setIsOnline(false)
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])

  // Initialize QR engine + QRious (badge rendering used elsewhere)
  useEffect(() => {
    initQrScanner()
    initQrious()
  }, [])

  // Validate Totem Token via Backend
  const validateToken = useCallback(async () => {
    if (!token) {
      setTotemValid(false)
      setTotemError('Nenhum código de terminal fornecido.')
      setLoadingTotem(false)
      return
    }

    setLoadingTotem(true)
    setTotemError('')

    try {
      const res = await fetch(`${pb.baseUrl}/backend/v1/totem/validate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      })

      const data = await res.json()

      if (res.ok && data.valid) {
        setTotemValid(true)
        setTotemData(data.totem)
        setFuncionarios(data.funcionarios || [])
        setRecentLogs(data.recentLogs || [])
      } else {
        setTotemValid(false)
        setTotemError(data.message || 'Este link de totem é inválido ou foi revogado.')
      }
    } catch (err: any) {
      setTotemValid(false)
      setTotemError('Falha ao conectar ao servidor do PontoIntel.')
    } finally {
      setLoadingTotem(false)
    }
  }, [token])

  useEffect(() => {
    validateToken()
  }, [validateToken])

  // Camera Management
  const startCamera = useCallback(
    async (preferredFacing?: 'user' | 'environment') => {
      setCameraError('')
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Câmera indisponível ou conexão não segura (HTTPS obrigatório).')
        setCameraActive(false)
        return
      }

      const facing = preferredFacing || cameraFacingRef.current
      cameraFacingRef.current = facing

      try {
        if (videoRef.current?.srcObject) {
          const stream = videoRef.current.srcObject as MediaStream
          stream.getTracks().forEach((t) => t.stop())
          videoRef.current.srcObject = null
        }

        let stream: MediaStream | null = null
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              width: { ideal: 1280 },
              height: { ideal: 720 },
              facingMode: facing,
            },
            audio: false,
          })
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false })
        }

        // Auto-restart se a câmera cair (track encerrado pelo sistema)
        stream.getVideoTracks().forEach((track) => {
          track.onended = () => {
            if (!restartTimeoutRef.current) {
              restartTimeoutRef.current = setTimeout(() => {
                restartTimeoutRef.current = null
                if (totemValid) {
                  startCamera(cameraFacingRef.current)
                }
              }, 1500)
            }
          }
        })

        if (videoRef.current && stream) {
          videoRef.current.srcObject = stream
          videoRef.current.onloadedmetadata = () => {
            videoRef.current?.play().catch(console.warn)
            setCameraActive(true)
          }
          if (videoRef.current.readyState >= 1) {
            videoRef.current.play().catch(console.warn)
            setCameraActive(true)
          }
        }
      } catch (err: any) {
        // Mensagens específicas por tipo de falha, sem travar o totem
        let msg = 'Erro ao acessar a câmera do terminal.'
        if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
          msg =
            'Permissão de câmera negada. Permita o acesso à câmera nas configurações do navegador deste terminal.'
        } else if (err?.name === 'NotFoundError' || err?.name === 'DevicesNotFoundError') {
          msg = 'Nenhuma câmera conectada foi encontrada neste terminal.'
        } else if (err?.name === 'NotReadableError' || err?.name === 'TrackStartError') {
          msg =
            'A câmera já está sendo usada por outro aplicativo ou aba. Feche-o e o totem reconecta sozinho.'
        } else if (err?.name === 'OverconstrainedError') {
          msg = 'Configuração de vídeo incompatível com a câmera deste terminal.'
        }
        setCameraError(msg)
        setCameraActive(false)
        // Tenta religar a câmera automaticamente em alguns segundos
        if (!restartTimeoutRef.current && totemValid) {
          restartTimeoutRef.current = setTimeout(() => {
            restartTimeoutRef.current = null
            startCamera(cameraFacingRef.current)
          }, 5000)
        }
      }
    },
    [totemValid],
  )

  useEffect(() => {
    if (totemValid) {
      startCamera()
    }
    return () => {
      if (videoRef.current?.srcObject) {
        const stream = videoRef.current.srcObject as MediaStream
        stream.getTracks().forEach((t) => t.stop())
        videoRef.current.srcObject = null
      }
      if (scanSessionTimerRef.current) clearTimeout(scanSessionTimerRef.current)
      if (scanCountdownTimerRef.current) clearInterval(scanCountdownTimerRef.current)
      if (restartTimeoutRef.current) clearTimeout(restartTimeoutRef.current)
    }
  }, [totemValid, startCamera])

  const stopScanSession = useCallback((reason: 'timeout' | 'manual' | 'success' = 'manual') => {
    if (scanSessionTimerRef.current) {
      clearTimeout(scanSessionTimerRef.current)
      scanSessionTimerRef.current = null
    }
    if (scanCountdownTimerRef.current) {
      clearInterval(scanCountdownTimerRef.current)
      scanCountdownTimerRef.current = null
    }

    setIsScanningActive(false)
    isScanningActiveRef.current = false
    setSessionSecondsLeft(0)
    setQrDetected(false)

    if (reason === 'timeout') {
      playErrorTone()
      setTimeoutNotice(true)
    }
  }, [])

  const startScanSession = useCallback(() => {
    if (processingLockRef.current) return
    if (!cameraActive) startCamera()

    setTimeoutNotice(false)
    setErrorMessage(null)
    setSuccessInfo(null)
    setQrDetected(false)

    if (scanSessionTimerRef.current) clearTimeout(scanSessionTimerRef.current)
    if (scanCountdownTimerRef.current) clearInterval(scanCountdownTimerRef.current)

    const TOTAL_SECONDS = 30
    setIsScanningActive(true)
    isScanningActiveRef.current = true
    setSessionSecondsLeft(TOTAL_SECONDS)

    scanCountdownTimerRef.current = setInterval(() => {
      setSessionSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(scanCountdownTimerRef.current)
          return 0
        }
        return prev - 1
      })
    }, 1000)

    scanSessionTimerRef.current = setTimeout(() => {
      stopScanSession('timeout')
    }, TOTAL_SECONDS * 1000)
  }, [cameraActive, startCamera, stopScanSession])

  // Process Ponto Success
  const handlePontoSuccess = useCallback(
    async (func: Funcionario) => {
      processingLockRef.current = true

      const now = new Date()
      const timeStr =
        extractTimeHHMM(now.toISOString()) ||
        now.toLocaleTimeString('pt-BR', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })

      const todayYMD = getTodayYMD()
      const empLogsToday = recentLogs.filter(
        (l) => l.funcionario_id === func.id && extractDateYMD(l.data_hora_servidor) === todayYMD,
      )
      const inferredOfflineTipo = inferNextTipo(empLogsToday)
      const geo = await getCurrentCoordinates()

      const result = await registrarPontoDirect({
        funcionario_id: func.id,
        funcionario_nome: func.nome,
        matricula: func.matricula,
        tipo_entrada: 'QR',
        tipo: inferredOfflineTipo,
        geolocalizacao: geo,
        dispositivo_origem: totemData?.identificador || 'totem-publico',
        totem_token: token,
      })

      if (result.duplicate) {
        playErrorTone()
        setErrorMessage('Batida já registrada há pouco. Aguarde 2 minutos.')
        stopScanSession('manual')
        setTimeout(() => {
          setErrorMessage(null)
          processingLockRef.current = false
        }, 3200)
        return
      }

      if (!result.ok) {
        playErrorTone()
        setErrorMessage(result.error || 'Erro ao registrar ponto')
        stopScanSession('manual')
        setTimeout(() => {
          setErrorMessage(null)
          processingLockRef.current = false
        }, 3200)
        return
      }

      playSuccessChime()
      const finalTipo: PontoTipo = result.tipo || result.record?.tipo || inferredOfflineTipo

      stopScanSession('success')

      setSuccessInfo({
        nome: func.nome,
        matricula: func.matricula,
        hora: timeStr,
        tipoPonto: finalTipo,
        offline: result.offline,
      })

      // Add to recent logs
      if (result.record) {
        setRecentLogs((prev) => [result.record!, ...prev.slice(0, 4)])
      }

      setTimeout(() => {
        setSuccessInfo(null)
        processingLockRef.current = false
      }, 3500)
    },
    [recentLogs, stopScanSession, token, totemData],
  )

  const handlePontoFailure = useCallback(
    (msg: string) => {
      processingLockRef.current = true
      playErrorTone()
      setErrorMessage(msg)
      stopScanSession('manual')

      setTimeout(() => {
        setErrorMessage(null)
        processingLockRef.current = false
      }, 3200)
    },
    [stopScanSession],
  )

  // QR Detection Loop — cada frame é protegido: um erro pontual nunca mata o loop
  useEffect(() => {
    if (!cameraActive || !totemValid) return

    let cancelled = false

    const runQrLoop = async () => {
      if (cancelled) return

      if (
        !isScanningActiveRef.current ||
        processingLockRef.current ||
        !videoRef.current ||
        videoRef.current.readyState < 2
      ) {
        requestAnimationFrame(runQrLoop)
        return
      }

      if (!isQrScannerReady() || !(window as any).QrScanner) {
        // Leitor ainda carregando — tenta de novo sem abortar
        setTimeout(() => requestAnimationFrame(runQrLoop), 400)
        return
      }

      try {
        const QrScanner = (window as any).QrScanner
        const result = await QrScanner.scanImage(videoRef.current, {
          returnDetailedScanResult: true,
        }).catch(() => null)

        if (result && result.data) {
          const rawCode = String(result.data).trim()
          const identificador = extrairIdentificadorCracha(rawCode)
          setQrDetected(true)

          const matched = encontrarFuncionarioPorCracha(funcionarios, identificador)

          if (matched && !isFuncionarioAtivo(matched)) {
            handlePontoFailure(
              `Funcionário ${matched.nome} está inativo. Procure o RH para reativar o cadastro.`,
            )
          } else if (matched) {
            await handlePontoSuccess(matched)
          } else if (!identificador) {
            handlePontoFailure(
              'QR Code ilegível ou payload vazio. Aproxime o crachá e tente novamente.',
            )
          } else {
            handlePontoFailure(
              'Crachá não reconhecido. Verifique se o QR Code é o do PontoIntel e se o funcionário está ativo (procure o RH).',
            )
          }
        }
      } catch {
        // frame sem QR ou decodificação falhou — segue para o próximo frame
      }

      if (!cancelled) {
        requestAnimationFrame(runQrLoop)
      }
    }

    const animId = requestAnimationFrame(runQrLoop)
    return () => {
      cancelled = true
      cancelAnimationFrame(animId)
    }
  }, [cameraActive, funcionarios, handlePontoFailure, handlePontoSuccess, totemValid])

  // Screen 1: Loading
  if (loadingTotem) {
    return (
      <div className="min-h-screen bg-[#0F172A] flex flex-col items-center justify-center p-6 text-white">
        <div className="w-16 h-16 rounded-2xl bg-teal-600/20 border border-teal-500/40 flex items-center justify-center animate-pulse mb-4">
          <ScanLine className="w-8 h-8 text-teal-400" />
        </div>
        <h2 className="text-xl font-bold tracking-tight">Carregando Totem PontoIntel...</h2>
        <p className="text-xs text-slate-400 mt-2 font-mono">Validando credencial do terminal</p>
      </div>
    )
  }

  // Screen 2: Invalid / Revoked Link
  if (!totemValid) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-[#0F172A] via-[#1E293B] to-[#0F172A] flex flex-col items-center justify-center p-6 text-white">
        <div className="w-full max-w-md bg-slate-900/90 border border-rose-900/60 rounded-3xl p-8 text-center shadow-2xl backdrop-blur-xl">
          <div className="w-16 h-16 rounded-2xl bg-rose-950/80 border border-rose-700/60 flex items-center justify-center text-rose-400 mx-auto mb-4">
            <AlertCircle className="w-8 h-8" />
          </div>
          <h2 className="text-xl font-bold text-white tracking-tight">Terminal Indisponível</h2>
          <p className="text-xs text-rose-300 mt-2 leading-relaxed">{totemError}</p>
          <div className="mt-6 pt-5 border-t border-slate-800 text-[11px] text-slate-400">
            <p>Este link exclusivo pode ter sido revogado ou regenerado pelo administrador.</p>
            <p className="mt-1">Entre em contato com o suporte ou gestor de RH da empresa.</p>
          </div>
          <button
            onClick={validateToken}
            className="mt-6 w-full py-2.5 px-4 bg-slate-800 hover:bg-slate-700 text-xs font-semibold rounded-xl transition-colors flex items-center justify-center gap-2"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Tentar Novamente</span>
          </button>
        </div>
      </div>
    )
  }

  // Screen 3: Live Totem Kiosk — somente leitura de QR Code / crachá
  return (
    <div className="min-h-screen bg-[#0F172A] text-white flex flex-col select-none overflow-hidden font-sans">
      {/* Kiosk Header */}
      <header className="h-16 px-6 bg-slate-900/90 border-b border-slate-800 flex items-center justify-between flex-shrink-0 z-20">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-teal-600 flex items-center justify-center text-white shadow-md shadow-teal-900/40">
            <Building2 className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold text-base tracking-tight text-white">
                {totemData?.nome || 'Totem de Ponto'}
              </span>
              <span className="text-[10px] font-bold bg-teal-950 border border-teal-700/60 text-teal-300 px-2 py-0.5 rounded-full uppercase tracking-wider">
                Quiosque
              </span>
            </div>
            <p className="text-[11px] text-slate-400">
              {totemData?.localizacao || 'Terminal de Ponto Fixo'}
            </p>
          </div>
        </div>

        {/* Live Clock & Connection Pill */}
        <div className="flex items-center gap-4">
          <div className="hidden sm:flex items-center gap-2 px-3 py-1 bg-slate-800/80 rounded-xl border border-slate-700/60 text-xs font-mono">
            <Clock className="w-3.5 h-3.5 text-teal-400" />
            <span className="font-bold text-slate-200">
              {currentTime.toLocaleTimeString('pt-BR')}
            </span>
          </div>

          <div
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-semibold border ${
              isOnline
                ? 'bg-emerald-950/60 text-emerald-300 border-emerald-800/50'
                : 'bg-amber-950/60 text-amber-300 border-amber-800/50'
            }`}
          >
            {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
            <span>{isOnline ? 'Online' : 'Offline'}</span>
          </div>
        </div>
      </header>

      {/* Main Kiosk Body */}
      <main className="flex-1 flex flex-col lg:flex-row relative overflow-hidden">
        {/* Left / Center Area: Camera Viewport */}
        <div className="flex-1 flex flex-col items-center justify-center p-4 lg:p-8 relative">
          <div className="relative w-full max-w-2xl aspect-[4/3] sm:aspect-[16/10] bg-black rounded-3xl overflow-hidden border-2 border-slate-800 shadow-2xl flex items-center justify-center">
            {/* Camera Video Stream */}
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={`w-full h-full object-cover ${
                cameraFacingMode === 'user' ? 'scale-x-[-1]' : ''
              }`}
            />

            {/* Camera Error Banner */}
            {cameraError && !successInfo && !errorMessage && (
              <div className="absolute bottom-4 left-4 right-4 bg-amber-950/90 border border-amber-700/60 text-amber-200 text-xs rounded-xl px-4 py-2.5 text-center z-10">
                {cameraError} — tentando reconectar automaticamente...
              </div>
            )}

            {/* Inactive Overlay (Wait for user click) */}
            {!isScanningActive && !successInfo && !errorMessage && (
              <div className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm flex flex-col items-center justify-center p-6 text-center z-10 animate-fade-in">
                <div className="w-20 h-20 rounded-3xl bg-teal-600/20 border-2 border-teal-500/40 flex items-center justify-center text-teal-400 mb-5 shadow-lg shadow-teal-900/30">
                  <QrCode className="w-10 h-10 animate-pulse" />
                </div>

                <h3 className="text-xl sm:text-2xl font-black text-white tracking-tight">
                  Leitura de Crachá QR
                </h3>
                <p className="text-xs sm:text-sm text-slate-300 max-w-sm mt-1 mb-6">
                  Aproxime o QR Code do seu crachá e clique no botão para iniciar a leitura.
                </p>

                <button
                  onClick={startScanSession}
                  className="px-8 py-4 bg-teal-600 hover:bg-teal-500 active:scale-95 text-white font-bold text-base rounded-2xl shadow-xl shadow-teal-900/50 flex items-center gap-3 transition-transform"
                >
                  <Sparkles className="w-5 h-5" />
                  <span>Iniciar Leitura de Ponto</span>
                </button>

                {timeoutNotice && (
                  <p className="text-[11px] text-amber-300 mt-4 bg-amber-950/40 px-3 py-1 rounded-lg border border-amber-800/40">
                    Tempo limite esgotado. Clique acima para tentar novamente.
                  </p>
                )}
              </div>
            )}

            {/* Active Scanning Guides & HUD */}
            {isScanningActive && (
              <div className="absolute inset-0 pointer-events-none z-10 flex flex-col items-center justify-between p-6">
                {/* Top Countdown + Camera Toggle */}
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-900/80 border border-teal-500/50 text-xs font-bold text-teal-300 backdrop-blur-md">
                    <div className="w-2 h-2 rounded-full bg-teal-400 animate-ping" />
                    <span>Leitura ativa: {sessionSecondsLeft}s</span>
                  </div>
                  <button
                    onClick={() => {
                      const next = cameraFacingMode === 'user' ? 'environment' : 'user'
                      setCameraFacingMode(next)
                      cameraFacingRef.current = next
                      startCamera(next)
                    }}
                    aria-label="Alternar câmera frontal ou traseira"
                    className="pointer-events-auto flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-900/80 border border-slate-700/60 text-xs font-semibold text-slate-200 backdrop-blur-md hover:bg-slate-800"
                  >
                    <CameraIcon className="w-3.5 h-3.5" />
                    <span>Alternar câmera</span>
                  </button>
                </div>

                {/* Center Target Box */}
                <div
                  className={`w-64 h-64 sm:w-72 sm:h-72 rounded-3xl border-4 transition-all duration-300 flex items-center justify-center ${
                    qrDetected
                      ? 'border-emerald-400 shadow-[0_0_30px_rgba(52,211,153,0.4)]'
                      : 'border-teal-400/80 border-dashed animate-pulse'
                  }`}
                >
                  <QrCode className="w-16 h-16 text-teal-300 opacity-40" />
                </div>

                {/* Bottom Instruction */}
                <div className="px-4 py-2 rounded-xl bg-slate-950/80 border border-slate-700/80 text-xs font-semibold text-slate-200 backdrop-blur-md">
                  Aponte o QR Code do seu crachá para a câmera
                </div>
              </div>
            )}

            {/* Success Overlay */}
            {successInfo && (
              <div className="absolute inset-0 bg-slate-950/90 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center z-20 animate-scale-up">
                <div className="w-20 h-20 rounded-full bg-emerald-500/20 border-2 border-emerald-400 flex items-center justify-center text-emerald-400 mb-4 shadow-xl shadow-emerald-950">
                  <CheckCircle2 className="w-10 h-10" />
                </div>
                <span className="text-[10px] uppercase font-bold tracking-widest text-emerald-400 bg-emerald-950/80 px-2.5 py-0.5 rounded-full border border-emerald-800">
                  Batida Registrada com Sucesso
                </span>
                <h3 className="text-2xl font-black text-white mt-2">{successInfo.nome}</h3>
                <p className="text-xs text-slate-300 font-mono mt-0.5">
                  Matrícula: {successInfo.matricula}
                </p>

                <div className="mt-4 flex items-center gap-3 bg-slate-900/80 px-4 py-2 rounded-2xl border border-slate-800">
                  <span className="text-sm font-bold text-teal-300">{successInfo.hora}</span>
                  <span className="text-slate-600">•</span>
                  <span className="text-xs font-semibold text-slate-200">
                    {getTipoMeta(successInfo.tipoPonto).label}
                  </span>
                </div>
              </div>
            )}

            {/* Error Overlay */}
            {errorMessage && (
              <div className="absolute inset-0 bg-slate-950/90 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center z-20 animate-shake">
                <div className="w-16 h-16 rounded-2xl bg-rose-950/80 border border-rose-600 flex items-center justify-center text-rose-400 mb-3">
                  <AlertCircle className="w-8 h-8" />
                </div>
                <h4 className="text-lg font-bold text-white">Não foi possível registrar</h4>
                <p className="text-xs text-rose-300 max-w-sm mt-1">{errorMessage}</p>
              </div>
            )}
          </div>
        </div>

        {/* Right Sidebar: Recent Clock-ins on this Totem */}
        <aside className="w-full lg:w-80 bg-slate-900/60 border-t lg:border-t-0 lg:border-l border-slate-800 p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-2">
                <Clock className="w-3.5 h-3.5 text-teal-400" />
                <span>Últimas Batidas no Totem</span>
              </h4>
              <span className="text-[10px] text-slate-500 font-mono">
                {funcionarios.length} ativos
              </span>
            </div>

            <div className="space-y-2.5">
              {recentLogs.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  Nenhuma batida registrada neste terminal hoje.
                </div>
              ) : (
                recentLogs.map((log) => {
                  const funcName =
                    log.expand?.funcionario_id?.nome ||
                    funcionarios.find((f) => f.id === log.funcionario_id)?.nome ||
                    'Colaborador'
                  const hora = extractTimeHHMM(log.data_hora_servidor) || '—'
                  const tipoMeta = getTipoMeta(log.tipo)

                  return (
                    <div
                      key={log.id}
                      className="p-3 bg-slate-800/50 rounded-2xl border border-slate-800 flex items-center justify-between text-xs"
                    >
                      <div className="min-w-0 flex-1 pr-2">
                        <span className="font-bold text-slate-200 block truncate">{funcName}</span>
                        <span className="text-[10px] text-teal-400 font-semibold">
                          {tipoMeta.label} • {log.tipo_entrada}
                        </span>
                      </div>
                      <span className="font-mono font-bold text-slate-300 text-xs flex-shrink-0">
                        {hora}
                      </span>
                    </div>
                  )
                })
              )}
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-slate-800/80 text-center">
            <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
              <ShieldCheck className="w-3.5 h-3.5 text-teal-400" />
              <span>PontoIntel • Quiosque Seguro</span>
            </div>
            <p className="text-[10px] text-slate-500 mt-0.5">
              Identificador: {totemData?.identificador}
            </p>
          </div>
        </aside>
      </main>
    </div>
  )
}
