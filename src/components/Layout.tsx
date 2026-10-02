import { useState } from 'react'
import { Outlet, NavLink, useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import {
  Camera,
  UserPlus,
  History,
  Users,
  ShieldAlert,
  FileSpreadsheet,
  LogOut,
  Menu,
  X,
  Wifi,
  WifiOff,
  Fingerprint,
  Clock,
} from 'lucide-react'

export default function Layout() {
  const { user, logout, isOnline, pendingCount } = useAuth()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const navigate = useNavigate()
  const location = useLocation()

  const handleLogout = () => {
    logout()
    navigate('/login')
  }

  const isTotemPage = location.pathname === '/'

  const navItems = [
    { name: 'Totem', path: '/', icon: Camera },
    { name: 'Cadastros', path: '/funcionarios/cadastrar', icon: UserPlus },
    { name: 'Histórico', path: '/historico', icon: History },
    { name: 'Funcionários', path: '/funcionarios', icon: Users },
    { name: 'Espelho de Ponto', path: '/admin?tab=espelho', icon: FileSpreadsheet },
    { name: 'Administração', path: '/admin', icon: ShieldAlert },
  ]

  const userName = user?.name || user?.email || 'Administrador'

  return (
    <div className="flex min-h-screen bg-[#F5F7FA]">
      {/* Desktop Sidebar (>=1025px) */}
      <aside className="hidden lg:flex flex-col w-[260px] bg-[#0F172A] text-slate-100 flex-shrink-0 border-r border-slate-800 fixed inset-y-0 left-0 z-30">
        {/* Brand Header */}
        <div className="p-6 border-b border-slate-800 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-teal-600 flex items-center justify-center text-white shadow-md shadow-teal-900/30">
            <Fingerprint className="w-6 h-6" />
          </div>
          <div>
            <div className="font-bold text-lg tracking-tight text-white flex items-center gap-1">
              <span>PontoIntel</span>
            </div>
            <div className="text-[10px] tracking-[0.2em] font-medium text-teal-400 uppercase">
              PONTO ELETRÔNICO
            </div>
          </div>
        </div>

        {/* Navigation */}
        <nav className="flex-1 p-4 space-y-1.5 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon
            return (
              <NavLink
                key={item.path}
                to={item.path}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-all ${
                    isActive
                      ? 'bg-teal-600/20 text-teal-400 border-l-4 border-teal-500 font-semibold'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/60'
                  }`
                }
              >
                <Icon className="w-5 h-5 flex-shrink-0" />
                <span>{item.name}</span>
              </NavLink>
            )
          })}
        </nav>

        {/* Connection status mini bar */}
        <div className="px-5 py-3 border-t border-slate-800/80 bg-slate-900/60 flex items-center justify-between text-xs">
          <div className="flex items-center gap-2">
            <span
              className={`w-2.5 h-2.5 rounded-full ${
                isOnline ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'
              }`}
            />
            <span className="text-slate-300">{isOnline ? 'Online' : 'Offline'}</span>
          </div>
          {pendingCount > 0 && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
              {pendingCount} pendente{pendingCount > 1 ? 's' : ''}
            </span>
          )}
        </div>

        {/* User Card at Footer */}
        <div className="p-4 border-t border-slate-800 bg-[#0F172A] flex items-center justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center font-bold text-teal-400 text-sm flex-shrink-0">
              {userName.charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-100 truncate">{userName}</p>
              <p className="text-xs text-slate-400 truncate">{user?.email || 'Admin'}</p>
            </div>
          </div>
          <button
            onClick={handleLogout}
            title="Sair do sistema"
            className="p-2 text-slate-400 hover:text-rose-400 hover:bg-slate-800/80 rounded-lg transition-colors flex-shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Mobile / Tablet Top Bar (<1025px) */}
      <div className="lg:hidden fixed top-0 inset-x-0 h-16 bg-[#0F172A] text-white z-40 px-4 flex items-center justify-between border-b border-slate-800 shadow-sm">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-teal-600 flex items-center justify-center text-white">
            <Fingerprint className="w-5 h-5" />
          </div>
          <span className="font-bold text-base tracking-tight">PontoIntel</span>
        </div>

        <div className="flex items-center gap-3">
          {pendingCount > 0 && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40">
              {pendingCount} pendente{pendingCount > 1 ? 's' : ''}
            </span>
          )}
          <span
            className={`w-2.5 h-2.5 rounded-full ${isOnline ? 'bg-emerald-500' : 'bg-amber-500'}`}
            title={isOnline ? 'Online' : 'Offline'}
          />
          <button
            onClick={() => setDrawerOpen(true)}
            className="p-2 text-slate-300 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
            aria-label="Abrir menu"
          >
            <Menu className="w-6 h-6" />
          </button>
        </div>
      </div>

      {/* Mobile Drawer Backdrop */}
      {drawerOpen && (
        <div
          className="lg:hidden fixed inset-0 bg-black/60 z-50 transition-opacity"
          onClick={() => setDrawerOpen(false)}
        />
      )}

      {/* Mobile Slide-in Drawer */}
      <div
        className={`lg:hidden fixed inset-y-0 left-0 w-[280px] bg-[#0F172A] text-white z-50 flex flex-col transform transition-transform duration-300 ease-in-out border-r border-slate-800 ${
          drawerOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="p-5 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-teal-600 flex items-center justify-center text-white">
              <Fingerprint className="w-5 h-5" />
            </div>
            <div>
              <div className="font-bold text-base">PontoIntel</div>
              <div className="text-[10px] text-teal-400 uppercase tracking-widest font-semibold">
                Totem & Ponto
              </div>
            </div>
          </div>
          <button
            onClick={() => setDrawerOpen(false)}
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 p-4 space-y-1.5 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon
            return (
              <NavLink
                key={item.path}
                to={item.path}
                onClick={() => setDrawerOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3.5 py-3 rounded-lg text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-teal-600 text-white font-semibold'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800'
                  }`
                }
              >
                <Icon className="w-5 h-5" />
                <span>{item.name}</span>
              </NavLink>
            )
          })}
        </nav>

        {/* Drawer Footer User Card */}
        <div className="p-4 border-t border-slate-800 bg-slate-900/80">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center font-bold text-teal-400 text-xs">
                {userName.charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-200 truncate">{userName}</p>
                <p className="text-[10px] text-slate-400 truncate">{user?.email}</p>
              </div>
            </div>
          </div>
          <button
            onClick={() => {
              setDrawerOpen(false)
              handleLogout()
            }}
            className="w-full flex items-center justify-center gap-2 py-2 px-3 text-xs font-medium text-rose-300 bg-rose-950/40 border border-rose-900/50 hover:bg-rose-950/80 rounded-lg transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>Sair do sistema</span>
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-h-screen lg:pl-[260px] pt-16 lg:pt-0">
        <main className="flex-1 flex flex-col">
          <Outlet />
        </main>

        {/* Minimal Footer on Totem index screen */}
        {isTotemPage && (
          <footer className="px-6 py-2.5 bg-white border-t border-[#E2E8F0] text-xs text-slate-500 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                className={`w-2 h-2 rounded-full ${isOnline ? 'bg-emerald-500' : 'bg-amber-500'}`}
              />
              <span className="font-medium text-slate-700">
                {isOnline ? 'Online — Servidor Skip Conectado' : 'Modo Offline Ativado'}
              </span>
              {pendingCount > 0 && (
                <span className="text-amber-600 font-semibold">
                  ({pendingCount} batida{pendingCount > 1 ? 's' : ''} em fila local)
                </span>
              )}
            </div>
            <div className="flex items-center gap-4 text-slate-400 text-[11px]">
              <span>PontoIntel v1.0 • Reconhecimento Facial & QR</span>
              <span>© {new Date().getFullYear()} Todos os direitos reservados</span>
            </div>
          </footer>
        )}
      </div>
    </div>
  )
}
