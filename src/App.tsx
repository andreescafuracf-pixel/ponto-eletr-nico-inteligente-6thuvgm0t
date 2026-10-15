/**
 * Main App Component - Handles routing, auth provider and layout
 */
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Toaster } from '@/components/ui/toaster'
import { Toaster as Sonner } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AuthProvider } from '@/contexts/AuthContext'

import Layout from '@/components/Layout'
import ProtectedRoute from '@/components/ProtectedRoute'

import Index from '@/pages/Index'
import Login from '@/pages/Login'
import SignUp from '@/pages/SignUp'
import ForgotPassword from '@/pages/ForgotPassword'
import ResetPassword from '@/pages/ResetPassword'
import VerifyEmail from '@/pages/VerifyEmail'
import ConfirmEmailChange from '@/pages/ConfirmEmailChange'
import Funcionarios from '@/pages/Funcionarios'
import CadastrarFuncionario from '@/pages/CadastrarFuncionario'
import Historico from '@/pages/Historico'
import Admin from '@/pages/Admin'
import MeuPonto from '@/pages/MeuPonto'
import TotemPublico from '@/pages/TotemPublico'
import NotFound from '@/pages/NotFound'

const App = () => (
  <BrowserRouter>
    <AuthProvider>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <Routes>
          {/* Public Auth Routes & Totem Kiosk link */}
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<SignUp />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/verify-email" element={<VerifyEmail />} />
          <Route path="/confirm-email-change" element={<ConfirmEmailChange />} />
          <Route path="/totem/:token" element={<Login />} />
          <Route path="/totem" element={<Login />} />
          <Route path="/totem-publico/:token" element={<TotemPublico />} />
          <Route path="/totem-publico" element={<TotemPublico />} />

          {/* Protected Routes wrapped in Main Layout */}
          <Route element={<ProtectedRoute />}>
            <Route element={<Layout />}>
              {/* Totem inicial: acessível para master, intermediario e totem */}
              <Route
                path="/"
                element={
                  <ProtectedRoute
                    allowedRoles={['master', 'intermediario', 'totem']}
                    redirectTo="/meu-ponto"
                  >
                    <Index />
                  </ProtectedRoute>
                }
              />

              {/* Meu Ponto: acessível para todos os perfis autenticados, tela principal do 'basico' */}
              <Route path="/meu-ponto" element={<MeuPonto />} />

              {/* Cadastros e Gestão de Funcionários: apenas master e intermediario */}
              <Route
                path="/funcionarios"
                element={
                  <ProtectedRoute
                    allowedRoles={['master', 'intermediario']}
                    redirectTo="/meu-ponto"
                  >
                    <Funcionarios />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/funcionarios/cadastrar"
                element={
                  <ProtectedRoute
                    allowedRoles={['master', 'intermediario']}
                    redirectTo="/meu-ponto"
                  >
                    <CadastrarFuncionario />
                  </ProtectedRoute>
                }
              />

              {/* Histórico Geral: apenas master e intermediario */}
              <Route
                path="/historico"
                element={
                  <ProtectedRoute
                    allowedRoles={['master', 'intermediario']}
                    redirectTo="/meu-ponto"
                  >
                    <Historico />
                  </ProtectedRoute>
                }
              />

              {/* Área de Administração e Permissões: apenas master */}
              <Route
                path="/admin"
                element={
                  <ProtectedRoute allowedRoles={['master']} redirectTo="/meu-ponto">
                    <Admin />
                  </ProtectedRoute>
                }
              />
            </Route>
          </Route>

          {/* 404 Fallback */}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </TooltipProvider>
    </AuthProvider>
  </BrowserRouter>
)

export default App
