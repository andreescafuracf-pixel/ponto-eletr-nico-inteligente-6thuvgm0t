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
  parseEmbedding,
} from '@/lib/faceEngine'
import { initQrScanner } from '@/lib/qrEngine'
import { initQrious } from '@/lib/qrBadge'
import {
  fetchFuncionariosAtivos,
  registrarPontoDirect,
  getCurrentCoordinates,
  getDeviceOrigin,
  setDeviceOrigin,
  getDeviceName,
  setDeviceName,
  fetchTotems,
} from '@/services/pontoService'
import type { Funcionario, PontoLog, PontoTipo, TotemDevice } from '@/types/ponto'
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
  ScanLine,
  StopCircle,
  Timer,
  ShieldAlert,
  Monitor,
  Settings2,
  Check,
} from 'lucide-react'

export default function Index() {
  const {
    isOnline,
    pendingCount,
    refreshPendingCount,
    isAuthenticated,
    isLoading: authLoading,
    token,
  } = useAuth()

  // Totem terminal identification
  const [currentDeviceId, setCurrentDeviceId] = useState<string>(getDeviceOrigin())
  const [currentDeviceName, setCurrentDeviceName] = useState<string>(getDeviceName())
  const [totemModalOpen, setTotemModalOpen] = useState(false)
  const [availableTotems, setAvailableTotems] = useState<TotemDevice[]>([])
  const [customTotemName, setCustomTotemName] = useState(currentDeviceName)
  const [customTotemId, setCustomTotemId] = useState(currentDeviceId)

  // Mode: 'face' or 'qr'
  const [mode, setMode] = useState<'face' | 'qr'>('face')

  // Operator-controlled scanning session:
  // When false: kiosk is idle ("Aguardando Operador / Colaborador").
  // Camera shows preview, but scanning is blocked and no points are registered.
  const [isScanningActive, setIsScanningActive] = useState(false)
  const [sessionSecondsLeft, setSessionSecondsLeft] = useState(0)
  const scanSessionTimerRef = useRef<any>(null)
  const scanCountdownTimerRef = useRef<any>(null)
  const isScanningActiveRef = useRef(false)

  // Keep ref in sync for high-frequency scan loops
  useEffect(() => {
    isScanningActiveRef.current = isScanningActive
  }, [isScanningActive])

  // Timeout feedback state
  const [timeoutNotice, setTimeoutNotice] = useState(false)

  // Employees cache
  const [funcionarios, setFuncionarios] = useState<Funcionario[]>([])
  const [recentLogs, setRecentLogs] = useState<PontoLog[]>([])

  // Video & Stream
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [cameraActive, setCameraActive] = useState(false)
  const [cameraError, setCameraError] = useState('')
  const [cameraFacingMode, setCameraFacingMode] = useState<'user' | 'environment'>('user')

  // State machine for liveness & matching
  const [instruction, setInstruction] = useState<'position' | 'blink' | 'processing'>('position')
  const [faceCentered, setFaceCentered] = useState(false)
  const [qrDetected, setQrDetected] = useState(false)

  // Track dynamic on-demand descriptors extracted from foto_referencia
  const photoDescriptorsRef = useRef<Map<string, number[]>>(new Map())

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

  // Load initial employees, recent logs and totems
  const loadInitialData = useCallback(async () => {
    // Only fetch if authenticated or when token is present
    if (!isAuthenticated && !token && !pb.authStore.isValid) {
      return
    }

    try {
      const [funcs, totemsList] = await Promise.all([fetchFuncionariosAtivos(), fetchTotems()])
      setFuncionarios(funcs)
      setAvailableTotems(totemsList)

      try {
        const logs = await pb.collection('ponto_logs').getList<PontoLog>(1, 5, {
          sort: '-data_hora_servidor',
          expand: 'funcionario_id',
          requestKey: null,
        })
        setRecentLogs(logs.items)
      } catch (logErr) {
        console.warn('Erro ao carregar logs recentes:', logErr)
      }
    } catch (err) {
      console.warn('Erro ao carregar dados iniciais no Totem:', err)
    }
  }, [isAuthenticated, token])

  const handleSaveTotemConfig = (selectedId: string, selectedName: string) => {
    setDeviceOrigin(selectedId)
    setDeviceName(selectedName)
    setCurrentDeviceId(selectedId)
    setCurrentDeviceName(selectedName)
    setTotemModalOpen(false)
  }

  // Load when auth state is hydrated and ready
  useEffect(() => {
    if (authLoading) return
    if (isAuthenticated || token || pb.authStore.isValid) {
      loadInitialData()
    }
  }, [isAuthenticated, authLoading, token, loadInitialData])

  // Realtime subscription on ponto_logs
  useRealtime<PontoLog>('ponto_logs', (e) => {
    if (e.action === 'create') {
      if (isAuthenticated || pb.authStore.isValid) {
        loadInitialData()
        refreshPendingCount()
      }
    }
  })

  // Realtime subscription on funcionarios
  useRealtime<Funcionario>('funcionarios', () => {
    if (isAuthenticated || pb.authStore.isValid) {
      loadInitialData()
    }
  })

  // Initialize face-api, QR scanner and QR generator
  useEffect(() => {
    initFaceApi()
    initQrScanner()
    initQrious()
  }, [])

  // Start Camera Stream with robust constraints and error detection
  const startCamera = useCallback(
    async (preferredFacingMode?: 'user' | 'environment') => {
      setCameraError('')

      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError(
          'Seu navegador não suporta captura de vídeo ou esta página não está em HTTPS.',
        )
        setCameraActive(false)
        return
      }

      const facing = preferredFacingMode || cameraFacingMode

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
              facingMode: facing,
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
    },
    [cameraFacingMode],
  )

  const toggleCameraFacingMode = useCallback(() => {
    const nextMode = cameraFacingMode === 'user' ? 'environment' : 'user'
    setCameraFacingMode(nextMode)
    startCamera(nextMode)
  }, [cameraFacingMode, startCamera])

  // Stop camera and clear timers on unmount or tab hide
  useEffect(() => {
    startCamera()
    return () => {
      if (videoRef.current?.srcObject) {
        const stream = videoRef.current.srcObject as MediaStream
        stream.getTracks().forEach((t) => t.stop())
        videoRef.current.srcObject = null
      }
      if (scanSessionTimerRef.current) clearTimeout(scanSessionTimerRef.current)
      if (scanCountdownTimerRef.current) clearInterval(scanCountdownTimerRef.current)
    }
  }, [startCamera])

  // Reset/cancel scan session back to idle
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
    setInstruction('position')
    setFaceCentered(false)
    setQrDetected(false)
    blinkHistoryRef.current = []

    if (reason === 'timeout') {
      playErrorTone()
      setTimeoutNotice(true)
    }
  }, [])

  // Start a controlled reading window (20 seconds)
  const startScanSession = useCallback(() => {
    if (processingLockRef.current) return
    if (!cameraActive) {
      startCamera()
    }

    // Reset previous notices / errors
    setTimeoutNotice(false)
    setErrorMessage(null)
    setSuccessInfo(null)
    setInstruction('position')
    setFaceCentered(false)
    setQrDetected(false)
    blinkHistoryRef.current = []

    if (scanSessionTimerRef.current) clearTimeout(scanSessionTimerRef.current)
    if (scanCountdownTimerRef.current) clearInterval(scanCountdownTimerRef.current)

    const TOTAL_SECONDS = 20
    setIsScanningActive(true)
    isScanningActiveRef.current = true
    setSessionSecondsLeft(TOTAL_SECONDS)

    // Interval to tick down remaining seconds
    scanCountdownTimerRef.current = setInterval(() => {
      setSessionSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(scanCountdownTimerRef.current)
          return 0
        }
        return prev - 1
      })
    }, 1000)

    // Hard timeout after 20s
    scanSessionTimerRef.current = setTimeout(() => {
      stopScanSession('timeout')
    }, TOTAL_SECONDS * 1000)
  }, [cameraActive, startCamera, stopScanSession])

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
        dispositivo_origem: currentDeviceId,
      })

      if (result.duplicate) {
        playErrorTone()
        setErrorMessage('Batida já registrada há pouco. Aguarde 2 minutos.')
        // End active scan window and return to waiting button
        stopScanSession('manual')
        setTimeout(() => {
          setErrorMessage(null)
          setInstruction('position')
          setFaceCentered(false)
          setQrDetected(false)
          blinkHistoryRef.current = []
          processingLockRef.current = false
        }, 3200)
        return
      }

      if (!result.ok) {
        playErrorTone()
        setErrorMessage(result.error || 'Erro ao registrar ponto')
        // End active scan window and return to waiting button
        stopScanSession('manual')
        setTimeout(() => {
          setErrorMessage(null)
          setInstruction('position')
          setFaceCentered(false)
          setQrDetected(false)
          blinkHistoryRef.current = []
          processingLockRef.current = false
        }, 3200)
        return
      }

      playSuccessChime()
      const finalTipo: PontoTipo = result.tipo || result.record?.tipo || inferredOfflineTipo

      // Turn off reading session immediately so no subsequent pass-by will scan
      stopScanSession('success')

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

      // Keep success overlay for 3.5 seconds then return to idle "Iniciar Leitura"
      setTimeout(() => {
        setSuccessInfo(null)
        setInstruction('position')
        setFaceCentered(false)
        setQrDetected(false)
        blinkHistoryRef.current = []
        processingLockRef.current = false
      }, 3500)
    },
    [loadInitialData, refreshPendingCount, recentLogs, stopScanSession],
  )

  // Handle identification failure
  const handlePontoFailure = useCallback(
    (msg: string) => {
      processingLockRef.current = true
      playErrorTone()
      setErrorMessage(msg)
      // Close scan window so unauthorized face/qr doesn't loop forever
      stopScanSession('manual')

      setTimeout(() => {
        setErrorMessage(null)
        setInstruction('position')
        setFaceCentered(false)
        setQrDetected(false)
        blinkHistoryRef.current = []
        processingLockRef.current = false
      }, 3200)
    },
    [stopScanSession],
  )
  // Recognition loop for Face Mode
  useEffect(() => {
    if (mode !== 'face' || !cameraActive) return

    let isRunning = true

    const runFaceLoop = async () => {
      if (!isRunning) return

      // Controlled kiosk: only scan and register when operator/collaborator pressed "Iniciar Leitura"
      if (
        !isScanningActiveRef.current ||
        processingLockRef.current ||
        !videoRef.current ||
        videoRef.current.readyState < 2
      ) {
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

              // 1. Initial check with currently loaded active employees
              let currentList = funcionarios.map((f) => ({
                ...f,
                embedding: parseEmbedding(f.embedding),
              }))

              let employeesWithBio = currentList.filter(
                (f) => f.ativo && isValidEmbedding(f.embedding),
              )

              // 2. Fallback: If no employees with valid embedding in local memory, re-fetch from backend
              // to pick up newly registered employees or updated descriptors without page reload
              if (employeesWithBio.length === 0) {
                try {
                  const freshList = await fetchFuncionariosAtivos()
                  currentList = freshList.map((f) => ({
                    ...f,
                    embedding: parseEmbedding(f.embedding),
                  }))
                  setFuncionarios(currentList)
                  employeesWithBio = currentList.filter(
                    (f) => f.ativo && isValidEmbedding(f.embedding),
                  )
                } catch (refreshErr) {
                  console.warn('Erro ao atualizar lista de funcionários no Totem:', refreshErr)
                }
              }

              // 3. Optional on-demand descriptor from foto_referencia for employees with photo but empty embedding
              const employeesWithPhotoOnly = currentList.filter(
                (f) => f.ativo && !isValidEmbedding(f.embedding) && f.foto_referencia,
              )
              if (employeesWithPhotoOnly.length > 0 && typeof window !== 'undefined') {
                for (const emp of employeesWithPhotoOnly) {
                  if (photoDescriptorsRef.current.has(emp.id)) {
                    const cachedDesc = photoDescriptorsRef.current.get(emp.id)!
                    employeesWithBio.push({
                      ...emp,
                      embedding: cachedDesc,
                    })
                    continue
                  }

                  try {
                    const imgUrl = pb.files.getURL(emp, emp.foto_referencia!)
                    const offscreenImg = new Image()
                    offscreenImg.crossOrigin = 'anonymous'
                    const loadedPromise = new Promise<boolean>((resolve) => {
                      offscreenImg.onload = () => resolve(true)
                      offscreenImg.onerror = () => resolve(false)
                    })
                    offscreenImg.src = imgUrl
                    const loaded = await loadedPromise
                    if (loaded) {
                      const photoCanvas = document.createElement('canvas')
                      photoCanvas.width = offscreenImg.naturalWidth || 300
                      photoCanvas.height = offscreenImg.naturalHeight || 300
                      const pCtx = photoCanvas.getContext('2d')
                      if (pCtx) {
                        pCtx.drawImage(offscreenImg, 0, 0)
                        const photoDet = await detectFaceAndDescriptor(photoCanvas)
                        if (photoDet && photoDet.descriptor && photoDet.descriptor.length) {
                          photoDescriptorsRef.current.set(emp.id, photoDet.descriptor)
                          employeesWithBio.push({
                            ...emp,
                            embedding: photoDet.descriptor,
                          })
                        }
                      }
                    }
                  } catch (photoDescErr) {
                    console.warn(
                      'Não foi possível gerar descriptor sob demanda para',
                      emp.nome,
                      photoDescErr,
                    )
                  }
                }
              }

              // 4. Diagnostic error messages according to system state
              const totalAtivos = currentList.filter((f) => f.ativo).length
              if (totalAtivos === 0) {
                handlePontoFailure('Nenhum funcionário ativo cadastrado no sistema.')
                return
              }

              if (employeesWithBio.length === 0) {
                handlePontoFailure(
                  `Existem ${totalAtivos} funcionários cadastrados, mas nenhum com biometria facial processada. Utilize o QR Code ou recadastre a foto do colaborador.`,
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

  // Process decoded QR with comprehensive matching and retrocompatibility
  const processDecodedQr = useCallback(
    async (decodedString: string) => {
      if (processingLockRef.current || !decodedString) return
      const cleanRaw = decodedString.trim()
      if (!cleanRaw) return

      processingLockRef.current = true
      setQrDetected(true)

      // 1. Direct match in local memory funcionarios list
      let matched: Funcionario | undefined = funcionarios.find(
        (f) => f.ativo && f.qr_code && f.qr_code.trim() === cleanRaw,
      )

      // 2. Case-insensitive match in local memory
      const cleanUpper = cleanRaw.toUpperCase()
      if (!matched) {
        matched = funcionarios.find(
          (f) =>
            f.ativo &&
            ((f.qr_code && f.qr_code.trim().toUpperCase() === cleanUpper) ||
              (f.matricula && f.matricula.trim().toUpperCase() === cleanUpper) ||
              (f.id && f.id.trim() === cleanRaw)),
        )
      }

      // 3. JSON payload parser (e.g. { matricula: "...", id: "...", hash: "..." })
      if (!matched && cleanRaw.startsWith('{') && cleanRaw.endsWith('}')) {
        try {
          const parsed = JSON.parse(cleanRaw)
          const candidates = [
            parsed.qr_code,
            parsed.qrCode,
            parsed.matricula,
            parsed.id,
            parsed.funcionario_id,
            parsed.hash,
            parsed.codigo,
          ]
            .filter(Boolean)
            .map((v) => String(v).trim().toUpperCase())

          for (const cand of candidates) {
            matched = funcionarios.find(
              (f) =>
                f.ativo &&
                ((f.qr_code && f.qr_code.trim().toUpperCase() === cand) ||
                  (f.matricula && f.matricula.trim().toUpperCase() === cand) ||
                  (f.id && f.id.trim().toUpperCase() === cand)),
            )
            if (matched) break
          }
        } catch {
          // ignore non-json
        }
      }

      // 4. Prefix strip (e.g. "PONTO:emp-101", "EMP:101", "CRACHA:...")
      if (!matched) {
        const colonIdx = cleanRaw.indexOf(':')
        if (colonIdx > 0 && colonIdx < 12) {
          const subValue = cleanRaw.substring(colonIdx + 1).trim()
          const subUpper = subValue.toUpperCase()
          matched = funcionarios.find(
            (f) =>
              f.ativo &&
              ((f.qr_code && f.qr_code.trim().toUpperCase() === subUpper) ||
                (f.matricula && f.matricula.trim().toUpperCase() === subUpper) ||
                (f.id && f.id.trim() === subValue)),
          )
        }
      }

      // 5. Query PocketBase backend directly if not found in loaded memory
      if (!matched) {
        try {
          const escaped = cleanRaw.replace(/"/g, '\\"')
          const safeFilter = `qr_code = "${escaped}" || matricula = "${escaped}" || id = "${escaped}"`
          const remoteRec = await pb
            .collection('funcionarios')
            .getFirstListItem<Funcionario>(safeFilter, { requestKey: null })
          if (remoteRec) {
            matched = remoteRec
          }
        } catch {
          // Fallback via authenticated HTTP endpoint
          try {
            const token = pb.authStore.token
            const filterParam = encodeURIComponent(
              `qr_code = "${cleanRaw.replace(/"/g, '\\"')}" || matricula = "${cleanRaw.replace(/"/g, '\\"')}" || id = "${cleanRaw.replace(/"/g, '\\"')}"`,
            )
            const resp = await fetch(
              `${pb.baseUrl}/api/collections/funcionarios/records?page=1&perPage=1&filter=${filterParam}`,
              {
                headers: {
                  'Content-Type': 'application/json',
                  ...(token ? { Authorization: `Bearer ${token}` } : {}),
                },
              },
            )
            if (resp.ok) {
              const resData = await resp.json()
              if (resData.items && resData.items.length > 0) {
                matched = resData.items[0]
              }
            }
          } catch {
            // not found
          }
        }
      }

      // 6. Substring containment fallback (only if code length >= 6)
      if (!matched && cleanUpper.length >= 6) {
        matched = funcionarios.find(
          (f) =>
            f.ativo &&
            ((f.qr_code &&
              (cleanUpper.includes(f.qr_code.trim().toUpperCase()) ||
                f.qr_code.trim().toUpperCase().includes(cleanUpper))) ||
              (f.matricula &&
                (cleanUpper.includes(f.matricula.trim().toUpperCase()) ||
                  f.matricula.trim().toUpperCase().includes(cleanUpper)))),
        )
      }

      if (matched) {
        if (!matched.ativo) {
          handlePontoFailure(
            `Funcionário "${matched.nome}" está desativado no sistema. Procure o RH.`,
          )
          return
        }
        await handlePontoSuccess(matched, 'QR')
      } else {
        // Check if an inactive employee matches
        const inactive = funcionarios.find(
          (f) =>
            !f.ativo &&
            ((f.qr_code && f.qr_code.trim().toUpperCase() === cleanUpper) ||
              (f.matricula && f.matricula.trim().toUpperCase() === cleanUpper)),
        )

        if (inactive) {
          handlePontoFailure(
            `Crachá de "${inactive.nome}" reconhecido, mas o colaborador está INATIVO no sistema.`,
          )
        } else {
          handlePontoFailure(
            `Crachá lido (${cleanRaw.length > 25 ? cleanRaw.slice(0, 22) + '...' : cleanRaw}) não cadastrado no sistema. Verifique com o RH.`,
          )
        }
      }
    },
    [funcionarios, handlePontoSuccess, handlePontoFailure],
  )

  // QR Code scanning loop (in QR Mode) with multi-scale, ROI and contrast binarization
  useEffect(() => {
    if (mode !== 'qr' || !cameraActive) return

    let isRunning = true
    let scanTimeoutId: ReturnType<typeof setTimeout> | null = null

    // Ensure jsQR decoder library is loaded
    initQrScanner().catch(console.warn)

    const scanFrame = async () => {
      if (!isRunning) return

      // Controlled kiosk: only scan when operator started a session and camera is actively delivering frames
      if (
        !isScanningActiveRef.current ||
        processingLockRef.current ||
        !videoRef.current ||
        videoRef.current.readyState < 2
      ) {
        if (isRunning) {
          scanTimeoutId = setTimeout(scanFrame, 100)
        }
        return
      }

      try {
        const v = videoRef.current
        const canvas = canvasRef.current || document.createElement('canvas')
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        const jsQR = typeof window !== 'undefined' ? (window as any).jsQR : null

        if (ctx && jsQR && v.videoWidth > 0 && v.videoHeight > 0) {
          const vw = v.videoWidth
          const vh = v.videoHeight
          let decodedPayload: string | null = null

          // PASS 1: Central Region of Interest (ROI) with high resolution (75% central square)
          const roiSize = Math.min(vw, vh) * 0.75
          const roiX = (vw - roiSize) / 2
          const roiY = (vh - roiSize) / 2

          canvas.width = 480
          canvas.height = 480
          ctx.drawImage(v, roiX, roiY, roiSize, roiSize, 0, 0, 480, 480)

          const roiData = ctx.getImageData(0, 0, 480, 480)
          let qrCodeResult = jsQR(roiData.data, roiData.width, roiData.height, {
            inversionAttempts: 'attemptBoth',
          })

          if (qrCodeResult && qrCodeResult.data && qrCodeResult.data.trim()) {
            decodedPayload = qrCodeResult.data.trim()
          }

          // PASS 2: Full frame scan if ROI didn't catch (user holds badge off-center)
          if (!decodedPayload) {
            const fullW = Math.min(vw, 640)
            const fullH = Math.round((fullW / vw) * vh)
            canvas.width = fullW
            canvas.height = fullH
            ctx.drawImage(v, 0, 0, fullW, fullH)

            const fullData = ctx.getImageData(0, 0, fullW, fullH)
            qrCodeResult = jsQR(fullData.data, fullData.width, fullData.height, {
              inversionAttempts: 'attemptBoth',
            })

            if (qrCodeResult && qrCodeResult.data && qrCodeResult.data.trim()) {
              decodedPayload = qrCodeResult.data.trim()
            }
          }

          // PASS 3: Contrast / Binarization pass (for glossy badges or harsh glare)
          if (!decodedPayload) {
            const binarized = ctx.getImageData(0, 0, canvas.width, canvas.height)
            const d = binarized.data
            for (let i = 0; i < d.length; i += 4) {
              const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]
              const val = lum > 128 ? 255 : 0
              d[i] = val
              d[i + 1] = val
              d[i + 2] = val
            }
            qrCodeResult = jsQR(binarized.data, binarized.width, binarized.height, {
              inversionAttempts: 'attemptBoth',
            })
            if (qrCodeResult && qrCodeResult.data && qrCodeResult.data.trim()) {
              decodedPayload = qrCodeResult.data.trim()
            }
          }

          // PASS 4: Secondary browser BarcodeDetector fallback if jsQR failed
          if (!decodedPayload && 'BarcodeDetector' in window) {
            try {
              const barcodeDetector = new (window as any).BarcodeDetector({
                formats: ['qr_code'],
              })
              const barcodes = await barcodeDetector.detect(canvas)
              if (barcodes && barcodes.length > 0 && barcodes[0].rawValue) {
                decodedPayload = String(barcodes[0].rawValue).trim()
              }
            } catch {
              /* ignore BarcodeDetector error */
            }
          }

          if (decodedPayload && isScanningActiveRef.current && !processingLockRef.current) {
            processDecodedQr(decodedPayload)
            return
          }
        }
      } catch (err) {
        // silent drop on frame glitch
      }

      if (isRunning) {
        scanTimeoutId = setTimeout(scanFrame, 100)
      }
    }

    scanTimeoutId = setTimeout(scanFrame, 150)

    return () => {
      isRunning = false
      if (scanTimeoutId) clearTimeout(scanTimeoutId)
    }
  }, [mode, cameraActive, processDecodedQr])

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
      {/* Modal para Selecionar ou Configurar Totem */}
      {totemModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden text-slate-800 animate-slide-up-success">
            <div className="p-5 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-teal-600 flex items-center justify-center text-white">
                  <Monitor className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-sm">Identificação do Totem</h3>
                  <p className="text-[11px] text-teal-300">
                    Terminal em que este navegador está rodando
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTotemModalOpen(false)}
                className="p-1 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5 text-xs">
              <div>
                <label className="font-semibold text-slate-700 block mb-2">
                  Totems Cadastrados no Sistema:
                </label>
                <div className="space-y-2">
                  {availableTotems.map((t) => {
                    const isSelected = currentDeviceId === t.identificador
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => handleSaveTotemConfig(t.identificador, t.nome)}
                        className={`w-full text-left p-3 rounded-xl border transition-all flex items-center justify-between ${
                          isSelected
                            ? 'bg-teal-50 border-teal-500 text-teal-900 shadow-sm'
                            : 'bg-slate-50 border-slate-200 hover:bg-slate-100 text-slate-700'
                        }`}
                      >
                        <div>
                          <div className="font-bold text-xs flex items-center gap-1.5">
                            <span>{t.nome}</span>
                            {t.ativo && (
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                            )}
                          </div>
                          <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                            ID: {t.identificador} {t.localizacao ? `• ${t.localizacao}` : ''}
                          </div>
                        </div>
                        {isSelected && <Check className="w-4 h-4 text-teal-600 flex-shrink-0" />}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100">
                <label className="font-semibold text-slate-700 block mb-1">
                  Ou Definir Nome / ID Personalizado:
                </label>
                <div className="space-y-2.5 mt-2">
                  <div>
                    <span className="text-[11px] text-slate-500 block mb-1">Nome do Terminal:</span>
                    <input
                      type="text"
                      value={customTotemName}
                      onChange={(e) => setCustomTotemName(e.target.value)}
                      placeholder="Ex: Totem Entrada Garagem"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#14B8A6]/40"
                    />
                  </div>
                  <div>
                    <span className="text-[11px] text-slate-500 block mb-1">
                      Identificador (ID Único):
                    </span>
                    <input
                      type="text"
                      value={customTotemId}
                      onChange={(e) => setCustomTotemId(e.target.value)}
                      placeholder="Ex: totem-garagem-01"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#14B8A6]/40"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (!customTotemName.trim() || !customTotemId.trim()) return
                      handleSaveTotemConfig(customTotemId.trim(), customTotemName.trim())
                    }}
                    className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl shadow-sm text-xs mt-2"
                  >
                    Salvar e Ativar Neste Totem
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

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
          <button
            type="button"
            onClick={toggleCameraFacingMode}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-300 hover:text-white hover:bg-slate-800 transition-all border-l border-slate-700/60 ml-1"
            title={
              cameraFacingMode === 'user'
                ? 'Alternar para câmera traseira'
                : 'Alternar para câmera frontal'
            }
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">
              {cameraFacingMode === 'user' ? 'Câm. Traseira' : 'Câm. Frontal'}
            </span>
          </button>
        </div>

        {/* Live Video Feed */}
        <div className="relative w-full h-full flex items-center justify-center">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className={`w-full h-full object-cover ${
              cameraFacingMode === 'user' ? 'transform -scale-x-100' : ''
            }`}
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
                onClick={() => startCamera()}
                className="mt-4 px-4 py-2.5 bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold rounded-xl flex items-center gap-2 shadow-lg btn-hover-scale"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Iniciar Câmera</span>
              </button>
            </div>
          )}

          {/* Active session top banner: countdown timer + cancel button */}
          {cameraActive && isScanningActive && !successInfo && !errorMessage && !timeoutNotice && (
            <div className="absolute top-4 left-4 z-20 flex items-center gap-3">
              <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-teal-500/90 text-white text-xs font-bold backdrop-blur-md shadow-lg border border-teal-300/40 animate-pulse">
                <span className="w-2 h-2 rounded-full bg-white animate-ping" />
                <span>Leitura Ativa</span>
                <span className="tabular-nums font-mono bg-teal-700/60 px-2 py-0.5 rounded-full text-[11px]">
                  {sessionSecondsLeft}s
                </span>
              </div>
              <button
                type="button"
                onClick={() => stopScanSession('manual')}
                className="px-3 py-1.5 rounded-full bg-slate-900/80 hover:bg-slate-800 text-slate-300 hover:text-white text-xs font-semibold backdrop-blur-md border border-slate-700 shadow-md transition-all flex items-center gap-1.5"
                title="Cancelar leitura"
              >
                <StopCircle className="w-3.5 h-3.5 text-rose-400" />
                <span>Cancelar</span>
              </button>
            </div>
          )}

          {/* OVERLAYS: When Session is ACTIVE */}
          {cameraActive &&
            isScanningActive &&
            mode === 'face' &&
            !successInfo &&
            !errorMessage &&
            !timeoutNotice && (
              <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center">
                {/* Oval Face Guide */}
                <div
                  className={`w-[240px] h-[310px] md:w-[280px] md:h-[360px] rounded-[50%] border-4 transition-all duration-300 ${
                    faceCentered
                      ? 'border-emerald-400 shadow-[0_0_25px_rgba(52,211,153,0.5)] animate-pulse-guide'
                      : 'border-teal-400 shadow-[0_0_20px_rgba(20,184,166,0.35)]'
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

          {cameraActive &&
            isScanningActive &&
            mode === 'qr' &&
            !successInfo &&
            !errorMessage &&
            !timeoutNotice && (
              <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center">
                {/* QR Scanning Bracket */}
                <div
                  className={`relative w-[240px] h-[240px] md:w-[280px] md:h-[280px] rounded-2xl transition-all duration-300 ${
                    qrDetected
                      ? 'border-4 border-emerald-400'
                      : 'border border-teal-400/40 shadow-[0_0_25px_rgba(20,184,166,0.25)]'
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
                  <div className="absolute inset-x-2 h-0.5 bg-teal-400/90 shadow-[0_0_12px_#14B8A6] animate-bounce top-1/2" />
                </div>

                {/* QR Instructions */}
                <div className="mt-6 px-5 py-2.5 rounded-full bg-slate-900/85 backdrop-blur-md border border-slate-700 text-white text-xs md:text-sm font-semibold flex items-center gap-2 shadow-xl">
                  <QrCode className="w-4 h-4 text-teal-400" />
                  <span>Aponte o QR Code ou Crachá para a câmera</span>
                </div>
              </div>
            )}

          {/* IDLE STATE: KIOSK WAITING FOR OPERATOR / COLLABORATOR BUTTON */}
          {cameraActive && !isScanningActive && !successInfo && !errorMessage && !timeoutNotice && (
            <div className="absolute inset-0 z-20 bg-slate-950/50 backdrop-blur-[2px] flex flex-col items-center justify-center p-6 text-center select-none">
              {/* Soft decorative ring */}
              <div className="relative mb-6">
                <div className="w-32 h-32 md:w-40 md:h-40 rounded-full border border-teal-500/20 bg-teal-950/30 flex items-center justify-center animate-pulse">
                  <div className="w-24 h-24 md:w-28 md:h-28 rounded-full border border-teal-400/40 bg-slate-900/80 flex items-center justify-center shadow-2xl">
                    {mode === 'face' ? (
                      <Camera className="w-10 h-10 md:w-12 md:h-12 text-teal-400" />
                    ) : (
                      <QrCode className="w-10 h-10 md:w-12 md:h-12 text-teal-400" />
                    )}
                  </div>
                </div>
              </div>

              <div className="max-w-md space-y-2 mb-6">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-900/80 border border-slate-700 text-slate-300 text-xs font-semibold backdrop-blur-md">
                  <span className="w-2 h-2 rounded-full bg-teal-400" />
                  <span>Totem em Espera • Toque para Registrar</span>
                </div>
                <h2 className="text-xl md:text-2xl font-bold text-white tracking-tight">
                  Pronto para a sua batida de ponto
                </h2>
                <p className="text-xs md:text-sm text-slate-300 max-w-sm mx-auto leading-relaxed">
                  Para evitar registros acidentais de pessoas passando em frente ao totem, toque no
                  botão abaixo antes de aproximar seu rosto ou crachá.
                </p>
              </div>

              {/* GIANT OPERATOR BUTTON */}
              <button
                type="button"
                onClick={startScanSession}
                className="group relative px-8 py-5 md:px-10 md:py-6 rounded-2xl bg-gradient-to-r from-teal-500 via-teal-600 to-emerald-600 text-white font-extrabold text-lg md:text-xl shadow-[0_10px_35px_rgba(13,148,136,0.45)] hover:shadow-[0_15px_45px_rgba(13,148,136,0.65)] hover:scale-105 active:scale-95 transition-all duration-200 border-2 border-teal-300/40 flex items-center gap-3 cursor-pointer"
              >
                <span className="absolute -inset-1 rounded-2xl bg-gradient-to-r from-teal-400 to-emerald-400 opacity-40 blur-lg group-hover:opacity-75 transition-opacity pointer-events-none" />
                <span className="relative flex items-center gap-3">
                  <ScanLine className="w-7 h-7 md:w-8 md:h-8 text-white animate-pulse" />
                  <span>INICIAR LEITURA DE PONTO</span>
                </span>
              </button>

              <p className="mt-4 text-[11px] text-slate-400">
                Modo selecionado:{' '}
                <span className="text-teal-300 font-semibold">
                  {mode === 'face' ? 'Reconhecimento Facial' : 'Crachá QR Code'}
                </span>
                {' • '}Janela de 20 segundos
              </p>
            </div>
          )}

          {/* TIMEOUT NOTICE OVERLAY CARD */}
          {timeoutNotice && (
            <div className="absolute inset-0 z-30 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
              <div className="w-full max-w-sm bg-slate-900 border-2 border-amber-500/80 rounded-2xl p-6 text-center shadow-2xl text-white animate-slide-up-success">
                <div className="w-14 h-14 rounded-full bg-amber-500/20 border border-amber-500 text-amber-400 flex items-center justify-center mx-auto mb-3 shadow-lg">
                  <Timer className="w-8 h-8" />
                </div>
                <div className="text-white font-bold text-lg">Tempo esgotado</div>
                <p className="text-xs text-slate-300 mt-2 leading-relaxed">
                  Nenhuma identificação foi confirmada durante a janela de leitura. Nenhuma batida
                  foi registrada.
                </p>
                <div className="mt-5 flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={startScanSession}
                    className="w-full py-3 px-4 bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold rounded-xl flex items-center justify-center gap-2 shadow-lg btn-hover-scale"
                  >
                    <ScanLine className="w-4 h-4" />
                    <span>Tentar Novamente</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTimeoutNotice(false)}
                    className="w-full py-2 px-3 text-slate-400 hover:text-white text-xs font-semibold"
                  >
                    Fechar
                  </button>
                </div>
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
            <span className="text-slate-300 font-medium flex items-center gap-1.5">
              <QrCode className="w-3.5 h-3.5 text-teal-400" />
              <span>Teste rápido de crachá:</span>
            </span>
            <div className="flex flex-wrap gap-1.5">
              {funcionarios.slice(0, 3).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    // Automatically activate reading session if idle and trigger test
                    if (!isScanningActiveRef.current) {
                      setIsScanningActive(true)
                      isScanningActiveRef.current = true
                    }
                    simulateSampleQr(f.qr_code)
                  }}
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
        {/* Terminal / Totem Identifier Header */}
        <div className="flex items-center justify-between p-3.5 bg-slate-900 text-white rounded-2xl border border-slate-800 shadow-sm">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-teal-600/30 text-teal-400 border border-teal-500/40 flex items-center justify-center flex-shrink-0">
              <Monitor className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-bold text-teal-400 uppercase tracking-widest">
                  TERMINAL ATUAL
                </span>
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              </div>
              <p className="text-xs font-bold text-slate-100 truncate" title={currentDeviceName}>
                {currentDeviceName}
              </p>
              <p className="text-[10px] font-mono text-slate-400 truncate">ID: {currentDeviceId}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setCustomTotemName(currentDeviceName)
              setCustomTotemId(currentDeviceId)
              setTotemModalOpen(true)
            }}
            className="p-2 text-slate-400 hover:text-teal-300 hover:bg-slate-800 rounded-xl transition-colors border border-slate-700/60"
            title="Trocar ou configurar nome do Totem"
          >
            <Settings2 className="w-4 h-4" />
          </button>
        </div>

        {/* Large Clock & Date */}
        <div className="bg-gradient-to-br from-slate-900 to-slate-800 text-white rounded-2xl p-6 shadow-md relative overflow-hidden">
          <div className="absolute -right-4 -bottom-4 w-24 h-24 bg-teal-500/10 rounded-full blur-xl pointer-events-none" />
          <div className="flex items-center justify-between mb-1">
            <div className="flex items-center gap-2 text-teal-400 text-xs font-semibold uppercase tracking-wider">
              <Clock className="w-3.5 h-3.5" />
              <span>Horário de Brasília</span>
            </div>
            {isScanningActive && (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-500/20 text-teal-300 border border-teal-500/40 animate-pulse">
                <span className="w-1.5 h-1.5 rounded-full bg-teal-400" />
                Escaneando ({sessionSecondsLeft}s)
              </span>
            )}
          </div>
          <div className="text-4xl md:text-5xl font-black tracking-tight tabular-nums text-white">
            {formattedTime}
          </div>
          <div className="text-xs text-slate-300 font-medium capitalize mt-1.5">
            {formattedDate}
          </div>
        </div>

        {/* Action Panel: Botão Iniciar Leitura no painel lateral também para comodidade */}
        <div className="p-4 rounded-xl border border-teal-200/80 bg-teal-50/60 flex flex-col gap-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-teal-900 font-bold text-xs uppercase tracking-wide">
              <ScanLine className="w-4 h-4 text-teal-700" />
              <span>Controle do Operador</span>
            </div>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                isScanningActive
                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                  : 'bg-slate-200 text-slate-700'
              }`}
            >
              {isScanningActive ? 'Janela Ativa' : 'Em Espera'}
            </span>
          </div>

          <p className="text-[11px] text-teal-800 leading-snug">
            {isScanningActive
              ? `Janela de leitura aberta. Aproximação de rosto ou crachá autorizada (${sessionSecondsLeft}s restantes).`
              : 'O totem não computa automaticamente quem passa. Clique para liberar 1 leitura.'}
          </p>

          {!isScanningActive ? (
            <button
              type="button"
              onClick={startScanSession}
              className="w-full py-2.5 px-3 bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold rounded-lg shadow-sm flex items-center justify-center gap-2 btn-hover-scale"
            >
              <ScanLine className="w-4 h-4" />
              <span>Iniciar Leitura de Ponto</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => stopScanSession('manual')}
              className="w-full py-2.5 px-3 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-lg shadow-sm flex items-center justify-center gap-2 btn-hover-scale"
            >
              <StopCircle className="w-4 h-4" />
              <span>Cancelar Leitura</span>
            </button>
          )}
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
