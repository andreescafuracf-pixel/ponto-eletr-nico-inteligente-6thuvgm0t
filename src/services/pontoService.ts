import pb from '@/lib/pocketbase/client'
import type { Funcionario, PontoLog, PendingClockIn, TotemDevice } from '@/types/ponto'
import { addPendingClockIn, getPendingClockIns, removePendingClockIn } from '@/lib/offlineQueue'
import { parseEmbedding } from '@/lib/faceEngine'

export function normalizeFuncionarioEmbedding(func: Funcionario): Funcionario {
  if (!func) return func
  const parsed = parseEmbedding(func.embedding)
  return {
    ...func,
    embedding: parsed,
  }
}

export function getDeviceOrigin(): string {
  if (typeof window === 'undefined') return 'web-totem-01'
  let id = localStorage.getItem('pontointel_device_id')
  if (!id) {
    id = 'web-totem-01'
    localStorage.setItem('pontointel_device_id', id)
  }
  return id
}

export function setDeviceOrigin(id: string): void {
  if (typeof window === 'undefined') return
  localStorage.setItem('pontointel_device_id', id)
}

export function getDeviceName(): string {
  if (typeof window === 'undefined') return 'Totem Portaria Principal'
  let name = localStorage.getItem('pontointel_device_name')
  if (!name) {
    name = 'Totem Portaria Principal'
    localStorage.setItem('pontointel_device_name', name)
  }
  return name
}

export function setDeviceName(name: string): void {
  if (typeof window === 'undefined') return
  localStorage.setItem('pontointel_device_name', name)
}

export async function fetchTotems(): Promise<TotemDevice[]> {
  try {
    const list = await pb.collection('totems').getFullList<TotemDevice>({
      sort: 'nome',
    })
    return list
  } catch (err) {
    console.warn('Erro ao carregar totems:', err)
    return []
  }
}

export function getCurrentCoordinates(): Promise<string> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      resolve('')
      return
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude.toFixed(6)
        const lng = pos.coords.longitude.toFixed(6)
        resolve(`${lat}, ${lng}`)
      },
      () => {
        resolve('')
      },
      { timeout: 5000, maximumAge: 60000 },
    )
  })
}

// Helper to wait briefly for authStore hydration if in progress
async function waitForAuthHydration(maxWaitMs = 1500): Promise<void> {
  if (pb.authStore.isValid) return
  const startTime = Date.now()
  while (Date.now() - startTime < maxWaitMs) {
    if (pb.authStore.isValid) return
    // Check if localStorage has pocketbase_auth that can be loaded
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = localStorage.getItem('pocketbase_auth')
      if (raw && !pb.authStore.isValid) {
        try {
          pb.authStore.loadFromCookie(document.cookie)
          if (pb.authStore.isValid) return
        } catch {
          // continue waiting
        }
      }
    }
    await new Promise((r) => setTimeout(r, 100))
  }
}

// Fallback fetch via raw HTTP request with token in Authorization header
async function fetchFuncionariosViaHttp(filter?: string): Promise<Funcionario[]> {
  const token = pb.authStore.token
  let authHeader = token ? `Bearer ${token}` : ''
  if (!authHeader && typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = localStorage.getItem('pocketbase_auth')
      if (raw) {
        const parsed = JSON.parse(raw)
        if (parsed.token) {
          authHeader = `Bearer ${parsed.token}`
        }
      }
    } catch {
      // ignore
    }
  }

  const queryParams = new URLSearchParams()
  queryParams.set('page', '1')
  queryParams.set('perPage', '500')
  queryParams.set('sort', 'nome')
  if (filter) {
    queryParams.set('filter', filter)
  }

  const url = `${pb.baseUrl}/api/collections/funcionarios/records?${queryParams.toString()}`
  const response = await fetch(url, {
    method: 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(authHeader ? { Authorization: authHeader } : {}),
    },
  })

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: Falha ao buscar funcionários`)
  }

  const data = await response.json()
  const items: Funcionario[] = data.items || []
  return items.map(normalizeFuncionarioEmbedding)
}

export async function fetchFuncionariosAtivos(): Promise<Funcionario[]> {
  await waitForAuthHydration(1200)

  // Try via SDK
  try {
    const records = await pb.collection('funcionarios').getFullList<Funcionario>({
      filter: 'ativo = true',
      sort: 'nome',
      requestKey: null, // Avoid auto-cancellation of concurrent queries
    })
    return records.map(normalizeFuncionarioEmbedding)
  } catch (sdkErr: any) {
    // If request was cancelled or 401/403 due to token hydration race, attempt authenticated HTTP fallback
    console.warn(
      'Tentativa via SDK falhou, usando fallback autenticado:',
      sdkErr?.message || sdkErr,
    )
    try {
      return await fetchFuncionariosViaHttp('ativo = true')
    } catch (httpErr) {
      console.error('Erro fatal ao buscar funcionários ativos:', httpErr)
      return []
    }
  }
}

export async function fetchAllFuncionarios(): Promise<Funcionario[]> {
  await waitForAuthHydration(1200)

  // Try via SDK
  try {
    const records = await pb.collection('funcionarios').getFullList<Funcionario>({
      sort: 'nome',
      requestKey: null, // Avoid auto-cancellation of concurrent queries
    })
    return records.map(normalizeFuncionarioEmbedding)
  } catch (sdkErr: any) {
    console.warn(
      'Tentativa via SDK falhou em fetchAllFuncionarios, usando fallback:',
      sdkErr?.message || sdkErr,
    )
    try {
      return await fetchFuncionariosViaHttp()
    } catch (httpErr) {
      console.error('Erro fatal em fetchAllFuncionarios:', httpErr)
      throw httpErr
    }
  }
}

export async function registrarPontoDirect(payload: {
  funcionario_id: string
  funcionario_nome: string
  matricula: string
  tipo_entrada: 'Facial' | 'QR' | 'Manual'
  data_hora_cliente?: string
  tipo?: 'entrada' | 'saida' | 'pausa_inicio' | 'pausa_fim'
  origem_registro?: 'auto' | 'manual'
  justificativa?: string
  registrado_por?: string
  dispositivo_origem?: string
  totem_token?: string
  local_id?: string
  geolocalizacao?: string
}): Promise<{
  ok: boolean
  record?: PontoLog
  tipo?: 'entrada' | 'saida' | 'pausa_inicio' | 'pausa_fim'
  offline?: boolean
  error?: string
  duplicate?: boolean
}> {
  const localId =
    payload.local_id || 'loc-' + Math.random().toString(36).substring(2, 12) + '-' + Date.now()
  const dispositivoOrigem = payload.dispositivo_origem || getDeviceOrigin()
  const clientTime =
    payload.data_hora_cliente || new Date().toISOString().replace('T', ' ').slice(0, 19)

  // Try direct hook endpoint
  if (navigator.onLine) {
    try {
      const response = await fetch(`${pb.baseUrl}/backend/v1/ponto/registrar`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(pb.authStore.token ? { Authorization: `Bearer ${pb.authStore.token}` } : {}),
        },
        body: JSON.stringify({
          funcionario_id: payload.funcionario_id,
          tipo_entrada: payload.tipo_entrada,
          tipo: payload.tipo,
          origem_registro: payload.origem_registro || 'auto',
          justificativa: payload.justificativa,
          registrado_por: payload.registrado_por,
          dispositivo_origem: dispositivoOrigem,
          totem_token: payload.totem_token,
          geolocalizacao: payload.geolocalizacao || '',
          data_hora_cliente: clientTime,
          local_id: localId,
        }),
      })

      if (response.status === 409) {
        const dupJson = await response.json().catch(() => ({}))
        return {
          ok: false,
          duplicate: true,
          error: dupJson.message || 'Batida já registrada há pouco. Aguarde 2 minutos.',
        }
      }

      if (response.ok) {
        const data = await response.json()
        return { ok: true, record: data.record, tipo: data.tipo || data.record?.tipo }
      }

      // If response is a 4xx logic error (inativo, etc.), return error without offline queueing
      if (response.status === 400 || response.status === 404) {
        const errJson = await response.json().catch(() => ({}))
        return { ok: false, error: errJson.message || 'Erro ao registrar ponto' }
      }
    } catch {
      // Network failed or server unreachable, fallback to offline queue
    }
  }

  // Offline or network error: Save in IndexedDB queue
  const pending: PendingClockIn = {
    local_id: localId,
    funcionario_id: payload.funcionario_id,
    funcionario_nome: payload.funcionario_nome,
    matricula: payload.matricula,
    data_hora_cliente: clientTime,
    tipo_entrada: payload.tipo_entrada,
    dispositivo_origem: dispositivoOrigem,
    geolocalizacao: payload.geolocalizacao || '',
    tipo: payload.tipo || 'entrada',
    origem_registro: payload.origem_registro || 'auto',
    justificativa: payload.justificativa,
    registrado_por: payload.registrado_por,
    retryCount: 0,
    created_at: Date.now(),
  }

  await addPendingClockIn(pending)
  return { ok: true, offline: true }
}

export async function drainOfflineQueue(onProgress?: (remaining: number) => void): Promise<number> {
  if (!navigator.onLine) return 0

  const items = await getPendingClockIns()
  if (!items.length) return 0

  let syncedCount = 0

  for (const item of items) {
    try {
      const res = await fetch(`${pb.baseUrl}/backend/v1/ponto/registrar`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(pb.authStore.token ? { Authorization: `Bearer ${pb.authStore.token}` } : {}),
        },
        body: JSON.stringify({
          funcionario_id: item.funcionario_id,
          tipo_entrada: item.tipo_entrada,
          tipo: item.tipo,
          origem_registro: item.origem_registro,
          justificativa: item.justificativa,
          registrado_por: item.registrado_por,
          dispositivo_origem: item.dispositivo_origem,
          geolocalizacao: item.geolocalizacao || '',
          data_hora_cliente: item.data_hora_cliente,
          local_id: item.local_id,
        }),
      })

      if (res.ok) {
        await removePendingClockIn(item.local_id)
        syncedCount++
        if (onProgress) {
          onProgress(items.length - syncedCount)
        }
      }
    } catch (err) {
      console.warn('Erro ao sincronizar item offline:', item.local_id, err)
      break // network might still be spotty, retry next tick
    }
  }

  return syncedCount
}
