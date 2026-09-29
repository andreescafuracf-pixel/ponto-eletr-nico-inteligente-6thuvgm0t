import pb from '@/lib/pocketbase/client'
import type { Funcionario, PontoLog, PendingClockIn } from '@/types/ponto'
import { addPendingClockIn, getPendingClockIns, removePendingClockIn } from '@/lib/offlineQueue'

export function getDeviceOrigin(): string {
  if (typeof window === 'undefined') return 'web-unknown'
  let id = localStorage.getItem('pontointel_device_id')
  if (!id) {
    id = 'web-' + Math.random().toString(36).substring(2, 10)
    localStorage.setItem('pontointel_device_id', id)
  }
  return id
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

export async function fetchFuncionariosAtivos(): Promise<Funcionario[]> {
  try {
    const records = await pb.collection('funcionarios').getFullList<Funcionario>({
      filter: 'ativo = true',
      sort: 'nome',
    })
    return records
  } catch (err) {
    console.error('Erro ao buscar funcionários:', err)
    return []
  }
}

export async function fetchAllFuncionarios(): Promise<Funcionario[]> {
  const records = await pb.collection('funcionarios').getFullList<Funcionario>({
    sort: 'nome',
  })
  return records
}

export async function registrarPontoDirect(payload: {
  funcionario_id: string
  funcionario_nome: string
  matricula: string
  tipo_entrada: 'Facial' | 'QR'
  data_hora_cliente?: string
  local_id?: string
  geolocalizacao?: string
}): Promise<{ ok: boolean; record?: PontoLog; offline?: boolean; error?: string }> {
  const localId =
    payload.local_id || 'loc-' + Math.random().toString(36).substring(2, 12) + '-' + Date.now()
  const dispositivoOrigem = getDeviceOrigin()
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
          dispositivo_origem: dispositivoOrigem,
          geolocalizacao: payload.geolocalizacao || '',
          data_hora_cliente: clientTime,
          local_id: localId,
        }),
      })

      if (response.ok) {
        const data = await response.json()
        return { ok: true, record: data.record }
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
