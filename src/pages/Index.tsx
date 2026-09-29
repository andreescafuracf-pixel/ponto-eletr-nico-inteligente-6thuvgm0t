import { useEffect, useRef, useState, useCallback } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import { useRealtime } from '@/hooks/use-realtime'
import { playSuccessChime, playErrorTone } from '@/lib/audioFeedback'
import {
  initFaceApi,
  isFaceApiReady,
  detectFaceAndDescriptor,
  cosineSimilarity,
  isValidEmbedding,
} from '@/lib/faceEngine'
import { initQrScanner } from '@/lib/qrEngine'
import { initQrious } from '@/lib/qrBadge'
import {
  fetchFuncionariosAtivos,
  registrarPontoDirect,
  getCurrentCoordinates,
} from '@/services/pontoService'
import type { Funcionario, PontoLog, PontoTipo } from '@/types/ponto'
import { inferNextTipo, getTipoMeta } from '@/lib/pontoCalculo'
import pb from '@/lib/pocketbase/client'
import {
  Camera,
  QrCode,
  UserPlus,
  CheckCircle2,
  XCircle,
  Wifi,
  WifiOff,
  Clock,
  Sparkles,
  Loader2,
  RefreshCw,
  VideoOff,
  AlertTriangle,
  LogIn,
  LogOut,
  Coffee,
  PlayCircle,
} from 'lucide-react'

export default function Index() {
  const { isOnline, pendingCount, refreshPendingCount } = useAuth()

  // Mode: 'face' or 'qr'
  const [mode, setMode] = useState<'face' | 'qr'>('face')

  // Employees cache
  const [funcionarios, setFuncionarios] = useState<Funcionario[]>([])
  const [recentLogs, setRecentLogs] = useState<PontoLog[]>([])

  // Video & Stream
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [cameraActive, setCameraActive] = useState(false)
  const [cameraError, setCameraError] = useState('')

  // State machine for liveness & matching
  // 'idle' -> 'face_detected' -> 'blink_challenge' -> 'processing' -> 'matched' / 'failed'
  const [instruction, setInstruction] = useState<'position' | 'blink' | 'processing'>('position')
  const [faceCentered, setFaceCentered] = useState(false)
  const [qrDetected, setQrDetected] = useState(false)

  // Result overlay
  const [successInfo, setSuccessInfo] = useState<{
    nome: string
    matricula: string
    hora: string
    avatarChar: string
    tipoEntrada: 'Facial' | 'QR'
    tipoPonto: PontoTipo
    offline?: boolean
  } | null>(null)

  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  // Realtime clock
  const [currentTime, setCurrentTime] = useState(new Date())

  // Processing lock
  const processingLockRef = useRef(false)
  const blinkHistoryRef = useRef<number[]>([])

  // Update clock every second
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])

  // Load initial employees and recent logs
  const loadInitialData = useCallback(async () => {
    try {
      const funcs = await fetchFuncionariosAtivos()
      setFuncionarios(funcs)

      const logs = await pb.collection('ponto_logs').getList<PontoLog>(1, 5, {
        sort: '-data_hora_servidor',
        expand: 'funcionario_id',
      })
      setRecentLogs(logs.items)
    } catch (err) {
      console.warn('Erro ao carregar dados iniciais:', err)
    }
  }, [])

  useEffect(() => {
    loadInitialData()
  }, [loadInitialData])

  // Realtime subscription on ponto_logs
  useRealtime<PontoLog>('ponto_logs', (e) => {
    if (e.action === 'create') {
      loadInitialData()
      refreshPendingCount()
    }
  })

  // Realtime subscription on funcionarios
  useRealtime<Funcionario>('funcionarios', () => {
    loadInitialData()
  })

  // Initialize face-api, QR scanner and QR generator
  useEffect(() => {
    initFaceApi()
    initQrScanner()
    initQrious()
  }, [])

  // Start Camera Stream with robust constraints and error detection
  const startCamera = useCallback(async () => {
    setCameraError('')

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Seu navegador não suporta captura de vídeo ou esta página não está em HTTPS.')
      setCameraActive(false)
      return
    }

    try {
      if (videoRef.current?.srcObject) {
        const oldStream = videoRef.current.srcObject as MediaStream
        oldStream.getTracks().forEach((t) => t.stop())
        videoRef.current.srcObject = null
      }

      let stream: MediaStream | null = null
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: 1280 },
            height: { ideal: 720 },
            facingMode: 'user',
          },
          audio: false,
        })
      } catch {
        // Fallback constraint
        stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: false,
        })
      }

      if (videoRef.current && stream) {
        videoRef.current.srcObject = stream
        videoRef.current.onloadedmetadata = () => {
          videoRef.current?.play().catch(console.warn)
          setCameraActive(true)
        }
        // Fallback if onloadedmetadata was already fired
        if (videoRef.current.readyState >= 1) {
          videoRef.current.play().catch(console.warn)
          setCameraActive(true)
        }
      }
    } catch (err: any) {
      console.error('Falha ao acessar câmera no Totem:', err)
      let msg = 'Não foi possível acessar a câmera do totem.'
      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        msg =
          'Permissão de câmera negada. Permita o acesso à câmera nas configurações do seu navegador.'
      } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
        msg = 'Nenhuma câmera conectada foi encontrada neste dispositivo.'
      } else if (err.name === 'NotReadableError' || err.name === 'TrackStartError') {
        msg =
          'A câmera já está sendo usada por outra aba ou aplicativo. Feche outras abas e recarregue.'
      } else if (err.name === 'OverconstrainedError') {
        msg = 'Configuração de vídeo incompatível com o hardware.'
      }
      setCameraError(msg)
      setCameraActive(false)
    }
  }, [])

  // Stop camera on unmount or tab hide
  useEffect(() => {
    startCamera()
    return () => {
      if (videoRef.current?.srcObject) {
        const stream = videoRef.current.srcObject as MediaStream
        stream.getTracks().forEach((t) => t.stop())
        videoRef.current.srcObject = null
      }
    }
  }, [startCamera])

  // Handle successful registration flow
  const handlePontoSuccess = useCallback(
    async (func: Funcionario, tipoEntrada: 'Facial' | 'QR') => {
      processingLockRef.current = true

      const now = new Date()
      const timeStr = now.toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })

      // Calculate offline fallback inferred sequence type
      const todayPrefix = now.toISOString().slice(0, 10)
      const empLogsToday = recentLogs.filter(
        (l) => l.funcionario_id === func.id && l.data_hora_servidor?.startsWith(todayPrefix),
      )
      const inferredOfflineTipo = inferNextTipo(empLogsToday)

      const geo = await getCurrentCoordinates()

      const result = await registrarPontoDirect({
        funcionario_id: func.id,
        funcionario_nome: func.nome,
        matricula: func.matricula,
        tipo_entrada: tipoEntrada,
        tipo: inferredOfflineTipo,
        geolocalizacao: geo,
      })

      if (result.duplicate) {
        playErrorTone()
        setErrorMessage('Batida já registrada há pouco. Aguarde 2 minutos.')
        setTimeout(() => {
          setErrorMessage(null)
          setInstruction('position')
          setFaceCentered(false)
          setQrDetected(false)
          blinkHistoryRef.current = []
          processingLockRef.current = false
        }, 2800)
        return
      }

      if (!result.ok) {
        playErrorTone()
        setErrorMessage(result.error || 'Erro ao registrar ponto')
        setTimeout(() => {
          setErrorMessage(null)
          setInstruction('position')
          setFaceCentered(false)
          setQrDetected(false)
          blinkHistoryRef.current = []
          processingLockRef.current = false
        }, 2800)
        return
      }

      playSuccessChime()
      const finalTipo: PontoTipo = result.tipo || result.record?.tipo || inferredOfflineTipo

      setSuccessInfo({
        nome: func.nome,
        matricula: func.matricula,
        hora: timeStr,
        avatarChar: func.nome.charAt(0).toUpperCase(),
        tipoEntrada,
        tipoPonto: finalTipo,
        offline: result.offline,
      })

      refreshPendingCount()
      loadInitialData()

      // Keep overlay for 3.4 seconds then resume scanning
      setTimeout(() => {
        setSuccessInfo(null)
        setInstruction('position')
        setFaceCentered(false)
        setQrDetected(false)
        blinkHistoryRef.current = []
        processingLockRef.current = false
      }, 3400)
    },
    [loadInitialData, refreshPendingCount, recentLogs],
  )

  // Handle identification failure
  const handlePontoFailure = useCallback((msg: string) => {
    processingLockRef.current = true
    playErrorTone()
    setErrorMessage(msg)

    setTimeout(() => {
      setErrorMessage(null)
      setInstruction('position')
      setFaceCentered(false)
      setQrDetected(false)
      blinkHistoryRef.current = []
      processingLockRef.current = false
    }, 2800)
  }, [])
  // Recognition loop for Face Mode
  useEffect(() => {
    if (mode !== 'face' || !cameraActive) return

    let isRunning = true

    const runFaceLoop = async () => {
      if (!isRunning) return
      if (processingLockRef.current || !videoRef.current || videoRef.current.readyState < 2) {
        requestAnimationFrame(runFaceLoop)
        return
      }

      if (!isFaceApiReady()) {
        // Face API still warming up, retry in 500ms
        setTimeout(() => requestAnimationFrame(runFaceLoop), 500)
        return
      }

      try {
        const detection = await detectFaceAndDescriptor(videoRef.current)

        if (detection && detection.box) {
          const vWidth = videoRef.current.videoWidth || 640
          const vHeight = videoRef.current.videoHeight || 480

          // Check if face is reasonably centered in frame (within central 70% zone)
          const centerX = detection.box.x + detection.box.width / 2
          const centerY = detection.box.y + detection.box.height / 2
          const isCentered =
            centerX > vWidth * 0.25 &&
            centerX < vWidth * 0.75 &&
            centerY > vHeight * 0.2 &&
            centerY < vHeight * 0.8 &&
            detection.box.width > vWidth * 0.15

          setFaceCentered(isCentered)

          if (isCentered) {
            // Liveness check: Eye blink tracking
            // EAR below 0.23 indicates closed/squinting eyes, above 0.24 indicates open eyes
            const avgEar = ((detection.leftEyeEar || 0.3) + (detection.rightEyeEar || 0.3)) / 2
            blinkHistoryRef.current.push(avgEar)
            if (blinkHistoryRef.current.length > 25) {
              blinkHistoryRef.current.shift()
            }

            // Check if user blinked (natural blink transition)
            const minEar = Math.min(...blinkHistoryRef.current)
            const maxEar = Math.max(...blinkHistoryRef.current)
            const hasBlinked = (maxEar >= 0.24 && minEar <= 0.22) || maxEar - minEar >= 0.05

            if (!hasBlinked) {
              setInstruction('blink')
            } else {
              // Blink verified! Now compare embedding against known employees
              setInstruction('processing')
              processingLockRef.current = true

              const currentEmbedding = detection.descriptor
              const employeesWithBio = funcionarios.filter(
                (f) => f.ativo && isValidEmbedding(f.embedding),
              )

              if (employeesWithBio.length === 0) {
                handlePontoFailure(
                  'Nenhum funcionário com biometria facial cadastrada na base. Utilize o QR Code ou cadastre a foto do colaborador.',
                )
                return
              }

              let bestMatch: Funcionario | null = null
              let highestSim = 0

              if (currentEmbedding && currentEmbedding.length) {
                for (const f of employeesWithBio) {
                  const sim = cosineSimilarity(currentEmbedding, f.embedding)
                  if (sim > highestSim) {
                    highestSim = sim
                    bestMatch = f
                  }
                }
              }

              // Match threshold: 0.52 for robust real-world lighting and camera variation
              if (bestMatch && highestSim >= 0.52) {
                await handlePontoSuccess(bestMatch, 'Facial')
              } else {
                handlePontoFailure(
                  'Rosto não reconhecido. Centralize o rosto com boa iluminação ou utilize o crachá QR Code.',
                )
              }
            }
          } else {
            setInstruction('position')
          }
        } else {
          setFaceCentered(false)
          setInstruction('position')
        }
      } catch (err) {
        console.warn('Face loop error:', err)
      }

      setTimeout(() => {
        requestAnimationFrame(runFaceLoop)
      }, 150)
    }

    const animId = requestAnimationFrame(runFaceLoop)
    return () => {
      isRunning = false
      cancelAnimationFrame(animId)
    }
  }, [mode, cameraActive, funcionarios, handlePontoSuccess, handlePontoFailure])

  // QR Code scanning loop (in QR Mode)
  useEffect(() => {
    if (mode !== 'qr' || !cameraActive) return

    let isRunning = true
    let html5QrScannerInstance: any = null

    // We can use an off-screen canvas to extract video frame and decode via html5-qrcode
    const scanInterval = setInterval(async () => {
      if (
        !isRunning ||
        processingLockRef.current ||
        !videoRef.current ||
        videoRef.current.readyState < 2
      ) {
        return
      }

      try {
        const v = videoRef.current
        const canvas = canvasRef.current || document.createElement('canvas')
        canvas.width = v.videoWidth || 640
        canvas.height = v.videoHeight || 480
        const ctx = canvas.getContext('2d')
        if (!ctx) return

        ctx.drawImage(v, 0, 0, canvas.width, canvas.height)

        if (window.Html5Qrcode && !html5QrScannerInstance) {
          try {
            html5QrScannerInstance = new window.Html5Qrcode('qr-hidden-canvas-target')
          } catch {
            /* intentionally ignored */
          }
        }

        // 1. Primary: jsQR scanning on canvas pixel data
        if (window.jsQR) {
          const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height)
          const qrCodeResult = window.jsQR(imgData.data, imgData.width, imgData.height, {
            inversionAttempts: 'attemptBoth',
          })
          if (qrCodeResult && qrCodeResult.data) {
            processDecodedQr(qrCodeResult.data)
            return
          }
        }

        // 2. Secondary: native BarcodeDetector if available
        if ('BarcodeDetector' in window) {
          try {
            const barcodeDetector = new (window as any).BarcodeDetector({
              formats: ['qr_code', 'code_128', 'ean_13'],
            })
            const barcodes = await barcodeDetector.detect(canvas)
            if (barcodes && barcodes.length > 0) {
              const rawValue = barcodes[0].rawValue
              processDecodedQr(rawValue)
              return
            }
          } catch {
            /* intentionally ignored */
          }
        }
      } catch (err) {
        // ignore scan errors
      }
    }, 300)

    return () => {
      isRunning = false
      clearInterval(scanInterval)
    }
  }, [mode, cameraActive])

  // Process decoded QR
  const processDecodedQr = useCallback(
    async (decodedString: string) => {
      if (processingLockRef.current) return
      processingLockRef.current = true
      setQrDetected(true)

      const cleanCode = decodedString.trim()
      // Look up in loaded funcionarios
      let matched = funcionarios.find((f) => f.qr_code === cleanCode)

      if (!matched) {
        // Fetch from PocketBase
        try {
          const remoteRec = await pb
            .collection('funcionarios')
            .getFirstListItem<Funcionario>(`qr_code = "${cleanCode}"`)
          matched = remoteRec
        } catch {
          /* intentionally ignored */
        }
      }

      if (matched) {
        if (!matched.ativo) {
          handlePontoFailure(`Funcionário "${matched.nome}" está desativado no sistema.`)
          return
        }
        await handlePontoSuccess(matched, 'QR')
      } else {
        handlePontoFailure(
          `Crachá (${cleanCode}) não encontrado no cadastro. Verifique se o QR foi impresso corretamente.`,
        )
      }
    },
    [funcionarios, handlePontoSuccess, handlePontoFailure],
  )

  // Simulation fallback button for testing QR with sample badge
  const simulateSampleQr = (sampleCode: string) => {
    processDecodedQr(sampleCode)
  }

  const formattedDate = currentTime.toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })

  const formattedTime = currentTime.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })

  return (
    <div className="flex-1 flex flex-col lg:flex-row h-full min-h-[calc(100vh-64px)] lg:min-h-screen bg-[#F5F7FA]">
      {/* Hidden container for QR helper */}
      <div id="qr-hidden-canvas-target" className="hidden" />
      <canvas ref={canvasRef} className="hidden" />

      {/* LEFT/CENTER: CAMERA KIOSK CAPTURE AREA (65% on desktop, ~60% on mobile) */}
      <div className="flex-1 relative flex flex-col items-center justify-center bg-slate-950 overflow-hidden min-h-[380px] lg:min-h-full">
        {/* Mode Toggle Tabs on Top of Camera */}
        <div className="absolute top-4 right-4 z-20 flex items-center bg-slate-900/80 backdrop-blur-md rounded-xl p-1 border border-slate-700/60 shadow-lg">
          <button
            onClick={() => {
              setMode('face')
              setInstruction('position')
              setFaceCentered(false)
            }}
            className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              mode === 'face'
                ? 'bg-teal-600 text-white shadow-sm'
                : 'text-slate-300 hover:text-white hover:bg-slate-800'
            }`}
          >
            <Camera className="w-4 h-4" />
            <span>Face</span>
          </button>
          <button
            onClick={() => {
              setMode('qr')
              setQrDetected(false)
            }}
            className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              mode === 'qr'
                ? 'bg-teal-600 text-white shadow-sm'
                : 'text-slate-300 hover:text-white hover:bg-slate-800'
            }`}
          >
            <QrCode className="w-4 h-4" />
            <span>QR Code</span>
          </button>
        </div>

        {/* Live Video Feed */}
        <div className="relative w-full h-full flex items-center justify-center">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="w-full h-full object-cover transform -scale-x-100"
          />

          {/* Camera Permission / Error Overlay */}
          {!cameraActive && (
            <div className="absolute inset-0 bg-slate-900/90 flex flex-col items-center justify-center p-6 text-center z-10 text-white">
              <VideoOff className="w-12 h-12 text-slate-500 mb-3" />
              <p className="text-sm font-semibold max-w-sm">
                {cameraError ||
                  'Câmera não iniciada. Toque no botão abaixo para conceder permissão.'}
              </p>
              <button
                onClick={startCamera}
                className="mt-4 px-4 py-2.5 bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold rounded-xl flex items-center gap-2 shadow-lg btn-hover-scale"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Iniciar Câmera</span>
              </button>
            </div>
          )}

          {/* OVERLAYS: Mode Face vs Mode QR */}
          {cameraActive && mode === 'face' && (
            <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center">
              {/* Oval Face Guide */}
              <div
                className={`w-[240px] h-[310px] md:w-[280px] md:h-[360px] rounded-[50%] border-4 transition-all duration-300 ${
                  faceCentered
                    ? 'border-emerald-400 shadow-[0_0_25px_rgba(52,211,153,0.5)] animate-pulse-guide'
                    : 'border-white/70 shadow-[0_0_15px_rgba(255,255,255,0.2)]'
                }`}
              />

              {/* Liveness instruction strip */}
              <div className="mt-6 px-5 py-2.5 rounded-full bg-slate-900/85 backdrop-blur-md border border-slate-700 text-white text-xs md:text-sm font-semibold tracking-wide flex items-center gap-2 shadow-xl">
                {instruction === 'position' && (
                  <>
                    <span className="w-2.5 h-2.5 rounded-full bg-teal-400 animate-ping" />
                    <span>Posicione o rosto no centro da tela</span>
                  </>
                )}
                {instruction === 'blink' && (
                  <>
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-400 animate-pulse" />
                    <span className="text-amber-300 font-bold">Pisque os olhos, por favor</span>
                  </>
                )}
                {instruction === 'processing' && (
                  <>
                    <Loader2 className="w-4 h-4 text-teal-400 animate-spin" />
                    <span className="text-teal-300">Processando identificação biométrica...</span>
                  </>
                )}
              </div>
            </div>
          )}

          {cameraActive && mode === 'qr' && (
            <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center">
              {/* QR Scanning Bracket */}
              <div
                className={`relative w-[240px] h-[240px] md:w-[280px] md:h-[280px] rounded-2xl transition-all duration-300 ${
                  qrDetected ? 'border-4 border-emerald-400' : 'border border-white/20'
                }`}
              >
                {/* 4 Corners brackets */}
                <div
                  className={`absolute top-0 left-0 w-8 h-8 border-t-4 border-l-4 rounded-tl-xl ${
                    qrDetected ? 'border-emerald-400' : 'border-teal-400'
                  }`}
                />
                <div
                  className={`absolute top-0 right-0 w-8 h-8 border-t-4 border-r-4 rounded-tr-xl ${
                    qrDetected ? 'border-emerald-400' : 'border-teal-400'
                  }`}
                />
                <div
                  className={`absolute bottom-0 left-0 w-8 h-8 border-b-4 border-l-4 rounded-bl-xl ${
                    qrDetected ? 'border-emerald-400' : 'border-teal-400'
                  }`}
                />
                <div
                  className={`absolute bottom-0 right-0 w-8 h-8 border-b-4 border-r-4 rounded-br-xl ${
                    qrDetected ? 'border-emerald-400' : 'border-teal-400'
                  }`}
                />
                {/* Animated scan line */}
                <div className="absolute inset-x-2 h-0.5 bg-teal-400/80 shadow-[0_0_10px_#14B8A6] animate-bounce top-1/2" />
              </div>

              {/* QR Instructions */}
              <div className="mt-6 px-5 py-2.5 rounded-full bg-slate-900/85 backdrop-blur-md border border-slate-700 text-white text-xs md:text-sm font-semibold flex items-center gap-2 shadow-xl">
                <QrCode className="w-4 h-4 text-teal-400" />
                <span>Aponte o QR Code ou Crachá para a câmera</span>
              </div>
            </div>
          )}

          {/* SUCCESS OVERLAY CARD */}
          {successInfo &&
            (() => {
              const meta = getTipoMeta(successInfo.tipoPonto)
              const isEntrada = successInfo.tipoPonto === 'entrada'
              const isSaida = successInfo.tipoPonto === 'saida'
              const isPausa =
                successInfo.tipoPonto === 'pausa_inicio' || successInfo.tipoPonto === 'pausa_fim'

              const cardBg = isEntrada
                ? 'bg-[#ECFDF5] border-emerald-500 text-emerald-900'
                : isSaida
                  ? 'bg-[#FFF1F2] border-rose-500 text-rose-900'
                  : 'bg-[#FFFBEB] border-amber-500 text-amber-900'

              const badgeBg = isEntrada
                ? 'bg-emerald-600 text-white'
                : isSaida
                  ? 'bg-rose-600 text-white'
                  : 'bg-amber-600 text-white'

              return (
                <div className="absolute inset-0 z-30 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
                  <div
                    className={`w-full max-w-sm border-2 rounded-3xl p-6 text-center shadow-2xl animate-slide-up-success ${cardBg}`}
                  >
                    {/* Action Icon Header */}
                    <div
                      className={`w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-3 shadow-lg ${badgeBg}`}
                    >
                      {isEntrada && <LogIn className="w-9 h-9" />}
                      {isSaida && <LogOut className="w-9 h-9" />}
                      {successInfo.tipoPonto === 'pausa_inicio' && <Coffee className="w-9 h-9" />}
                      {successInfo.tipoPonto === 'pausa_fim' && <PlayCircle className="w-9 h-9" />}
                    </div>

                    {/* Status Banner */}
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider mb-2 shadow-sm border border-black/10 bg-white/80">
                      <span className={`w-2.5 h-2.5 rounded-full ${meta.dot} animate-pulse`} />
                      <span>{meta.actionName}</span>
                    </div>

                    <h3 className="font-bold text-lg text-slate-900">
                      Ponto registrado: {successInfo.nome}
                    </h3>
                    <p className="text-xs text-slate-600 font-medium mt-0.5">
                      {meta.actionName} às{' '}
                      <span className="font-bold text-slate-900">{successInfo.hora}</span>
                    </p>

                    <div className="mt-4 pt-3 border-t border-black/10 flex items-center justify-between text-xs text-slate-700">
                      <span className="font-mono text-[11px]">
                        Matrícula: {successInfo.matricula}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full font-semibold text-[11px] bg-white/80 border border-slate-300">
                        {successInfo.tipoEntrada === 'Facial'
                          ? 'Reconhecimento Facial'
                          : 'Crachá QR Code'}
                      </span>
                    </div>

                    {successInfo.offline && (
                      <p className="mt-3 text-[11px] font-semibold text-amber-800 bg-amber-100/90 border border-amber-300 px-2 py-1 rounded-lg">
                        Salvo localmente (offline) — sincronizará com a rede.
                      </p>
                    )}
                  </div>
                </div>
              )
            })()}

          {/* ERROR OVERLAY CARD */}
          {errorMessage && (
            <div className="absolute inset-0 z-30 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
              <div className="w-full max-w-sm bg-[#FEF2F2] border-2 border-rose-500 rounded-2xl p-6 text-center shadow-2xl animate-shake-error">
                <div className="w-14 h-14 rounded-full bg-rose-500 text-white flex items-center justify-center mx-auto mb-3 shadow-lg shadow-rose-600/30">
                  <XCircle className="w-8 h-8" />
                </div>
                <div className="text-rose-900 font-bold text-lg">Não foi possível identificar</div>
                <p className="text-xs text-rose-700 mt-2">{errorMessage}</p>
              </div>
            </div>
          )}
        </div>

        {/* Quick QR Simulator bar on bottom of capture area (convenience for testing badges without physical print) */}
        {mode === 'qr' && funcionarios.length > 0 && (
          <div className="absolute bottom-3 inset-x-3 z-20 bg-slate-900/90 backdrop-blur-md rounded-xl p-2.5 border border-slate-700 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-300 font-medium">Testar leitura rápida de crachá:</span>
            <div className="flex flex-wrap gap-1.5">
              {funcionarios.slice(0, 3).map((f) => (
                <button
                  key={f.id}
                  onClick={() => simulateSampleQr(f.qr_code)}
                  className="px-2.5 py-1 bg-slate-800 hover:bg-teal-600 text-slate-200 hover:text-white rounded-md text-[11px] font-medium transition-colors border border-slate-700"
                >
                  {f.nome.split(' ')[0]} ({f.matricula})
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* RIGHT SIDE PANEL (35% on desktop, stacked below on mobile) */}
      <div className="w-full lg:w-[380px] xl:w-[420px] bg-white border-l border-[#E2E8F0] flex flex-col p-6 space-y-6">
        {/* Large Clock & Date */}
        <div className="bg-gradient-to-br from-slate-900 to-slate-800 text-white rounded-2xl p-6 shadow-md relative overflow-hidden">
          <div className="absolute -right-4 -bottom-4 w-24 h-24 bg-teal-500/10 rounded-full blur-xl pointer-events-none" />
          <div className="flex items-center gap-2 text-teal-400 text-xs font-semibold uppercase tracking-wider mb-1">
            <Clock className="w-3.5 h-3.5" />
            <span>Horário de Brasília</span>
          </div>
          <div className="text-4xl md:text-5xl font-black tracking-tight tabular-nums text-white">
            {formattedTime}
          </div>
          <div className="text-xs text-slate-300 font-medium capitalize mt-1.5">
            {formattedDate}
          </div>
        </div>

        {/* Connection & Offline Status */}
        <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div
              className={`w-3 h-3 rounded-full ${
                isOnline ? 'bg-emerald-500 shadow-[0_0_8px_#10B981]' : 'bg-amber-500 animate-pulse'
              }`}
            />
            <div>
              <p className="text-xs font-bold text-slate-900">
                {isOnline ? 'Sincronizado' : 'Modo Offline'}
              </p>
              <p className="text-[11px] text-slate-500">
                {isOnline
                  ? 'Registros salvos em tempo real'
                  : `Fila local ativa: ${pendingCount} batida(s)`}
              </p>
            </div>
          </div>
          {pendingCount > 0 && (
            <span className="px-2.5 py-1 text-xs font-bold rounded-full bg-amber-100 text-amber-800 border border-amber-300">
              {pendingCount} pendente{pendingCount > 1 ? 's' : ''}
            </span>
          )}
        </div>

        {/* Recent Clock-ins List */}
        <div className="flex-1 flex flex-col min-h-[220px]">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Últimas Batidas (Tempo Real)
            </h3>
            <span className="text-[10px] bg-teal-50 text-teal-700 px-2 py-0.5 rounded font-semibold border border-teal-200">
              Ao vivo
            </span>
          </div>

          <div className="flex-1 space-y-2.5 overflow-y-auto pr-1">
            {recentLogs.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                Nenhuma batida registrada hoje ainda.
              </div>
            ) : (
              recentLogs.map((log) => {
                const func = log.expand?.funcionario_id
                const nome = func?.nome || 'Funcionário'
                const horaFormatada = log.data_hora_servidor
                  ? new Date(log.data_hora_servidor).toLocaleTimeString('pt-BR', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : '--:--'

                return (
                  <div
                    key={log.id}
                    className="p-3 bg-white hover:bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between transition-colors shadow-sm"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-full bg-teal-50 border border-teal-200 text-teal-700 font-bold text-xs flex items-center justify-center flex-shrink-0">
                        {nome.charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-800 truncate">{nome}</p>
                        <p className="text-[10px] text-slate-500">
                          {func?.cargo || func?.matricula || 'Colaborador'}
                        </p>
                      </div>
                    </div>
                    <div className="text-right flex-shrink-0 ml-2">
                      <div className="text-xs font-bold text-slate-800 tabular-nums">
                        {horaFormatada}
                      </div>
                      <div className="flex items-center justify-end gap-1 mt-0.5">
                        {log.tipo && (
                          <span
                            className={`px-1.5 py-0.5 text-[9px] font-bold rounded border ${getTipoMeta(log.tipo).bg} ${getTipoMeta(log.tipo).text} ${getTipoMeta(log.tipo).border}`}
                          >
                            {getTipoMeta(log.tipo).label}
                          </span>
                        )}
                        <span
                          className={`inline-block px-1 py-0.5 text-[9px] font-bold rounded ${
                            log.tipo_entrada === 'Facial'
                              ? 'bg-blue-50 text-blue-700 border border-blue-200'
                              : log.tipo_entrada === 'QR'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-purple-50 text-purple-700 border border-purple-200'
                          }`}
                        >
                          {log.tipo_entrada}
                        </span>
                      </div>
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </div>

        {/* CTA: Cadastrar Funcionário */}
        <div className="pt-2">
          <Link
            to="/funcionarios/cadastrar"
            className="w-full py-3 px-4 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl flex items-center justify-center gap-2 shadow-sm btn-hover-scale"
          >
            <UserPlus className="w-4 h-4 text-teal-400" />
            <span>Cadastrar Novo Funcionário</span>
          </Link>
        </div>
      </div>
    </div>
  )
}
