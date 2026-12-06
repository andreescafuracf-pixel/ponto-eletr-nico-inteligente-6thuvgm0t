import type { RecordModel } from 'pocketbase'

export type PontoTipo = 'entrada' | 'saida' | 'pausa_inicio' | 'pausa_fim'
export type OrigemRegistro = 'auto' | 'manual'
export type TipoEntrada = 'Facial' | 'QR' | 'Manual'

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
  /** Jornada contratual semanal em horas decimais (ex.: 44). Vazio = padrão 44h (CLT). */
  carga_horaria_semanal?: number
}

export interface PontoLog extends RecordModel {
  funcionario_id: string
  expand?: {
    funcionario_id?: Funcionario
  }
  data_hora_servidor: string
  data_hora_cliente?: string
  tipo_entrada: TipoEntrada
  dispositivo_origem: string
  geolocalizacao?: string
  sincronizado: boolean
  local_id?: string
  tipo?: PontoTipo
  origem_registro?: OrigemRegistro
  justificativa?: string
  registrado_por?: string
}

export interface PendingClockIn {
  local_id: string
  funcionario_id: string
  funcionario_nome: string
  matricula: string
  data_hora_cliente: string
  tipo_entrada: TipoEntrada
  dispositivo_origem: string
  geolocalizacao?: string
  tipo?: PontoTipo
  origem_registro?: OrigemRegistro
  justificativa?: string
  registrado_por?: string
  retryCount?: number
  created_at: number
}

export type UserRole = 'master' | 'intermediario' | 'basico' | 'totem' | 'admin' | 'usuario'

export interface SystemUser {
  id: string
  email: string
  name?: string
  role?: UserRole
  funcionario_id?: string
  totem_token?: string
  verified: boolean
  created: string
  updated?: string
}

export interface TotemDevice extends RecordModel {
  nome: string
  identificador: string
  localizacao?: string
  ativo: boolean
  public_token?: string
  token_ativo?: boolean
}
