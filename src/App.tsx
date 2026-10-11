import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { RequirePlayer } from './context/RequirePlayer.tsx'
import { isSupabaseConfigured } from './lib/supabase.ts'
import { AdminPage } from './pages/AdminPage.tsx'
import { AlbumPage } from './pages/AlbumPage.tsx'
import { HomePage } from './pages/HomePage.tsx'
import { JoinPage } from './pages/JoinPage.tsx'
import { PackPage } from './pages/PackPage.tsx'
import { ResetPasswordPage } from './pages/ResetPasswordPage.tsx'
import { SetupPage } from './pages/SetupPage.tsx'

export default function App() {
  if (!isSupabaseConfigured) return <SetupPage />

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/join" element={<JoinPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route element={<RequirePlayer />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/pack" element={<PackPage />} />
          <Route path="/album/:groupId" element={<AlbumPage />} />
          <Route path="/admin" element={<AdminPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
