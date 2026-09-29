import type { RecordModel } from 'pocketbase'

export interface Funcionario extends RecordModel {
  nome: string
  matricula: string
  cargo?: string
  setor?: string
  email_corporativo?: string
  telefone?: string
  foto_referencia?: string
  embedding?: number[]
  qr_code: string
  ativo: boolean
}

export interface PontoLog extends RecordModel {
  funcionario_id: string
  expand?: {
    funcionario_id?: Funcionario
  }
  data_hora_servidor: string
  data_hora_cliente?: string
  tipo_entrada: 'Facial' | 'QR'
  dispositivo_origem: string
  geolocalizacao?: string
  sincronizado: boolean
  local_id?: string
}

export interface PendingClockIn {
  local_id: string
  funcionario_id: string
  funcionario_nome: string
  matricula: string
  data_hora_cliente: string
  tipo_entrada: 'Facial' | 'QR'
  dispositivo_origem: string
  geolocalizacao?: string
  retryCount?: number
  created_at: number
}
