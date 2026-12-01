import { BrowserRouter, Routes, Route, Navigate } from 'react-router'
import { SesionProvider, useSesion } from './context/Sesion'
import { configuracionLista } from './lib/supabase'
import Marco from './components/Marco'
import Entrar from './pages/Entrar'
import CompletarRegistro from './pages/CompletarRegistro'
import Botiquin from './pages/Botiquin'
import Escanear from './pages/Escanear'
import Conciliacion from './pages/Conciliacion'
import Recordatorios from './pages/Recordatorios'
import Perfil from './pages/Perfil'

function Rutas() {
  const { sesion, perfil, errorPerfil, cargarPerfil, salir } = useSesion()
  if (sesion === undefined) return <p className="pantalla-centrada">Cargando…</p>
  if (!sesion) return <Entrar />
  if (errorPerfil) {
    return (
      <div className="pantalla-centrada">
        <h2>No se pudo cargar tu perfil</h2>
        <p className="error" role="alert">{errorPerfil}</p>
        <p className="sutil">Si el servidor acaba de despertar en Render, espera unos segundos y vuelve a intentar.</p>
        <button className="primario ancho" onClick={cargarPerfil}>Reintentar</button>
        <button className="enlace" onClick={salir}>Cerrar sesión</button>
      </div>
    )
  }
  if (!perfil) return <p className="pantalla-centrada">Cargando tu perfil…</p>
  if (!perfil.registro_completo) return <CompletarRegistro />

  return (
    <Routes>
      <Route element={<Marco />}>
        <Route index element={<Botiquin />} />
        <Route path="escanear" element={<Escanear />} />
        <Route path="conciliacion" element={<Conciliacion />} />
        <Route path="recordatorios" element={<Recordatorios />} />
        <Route path="perfil" element={<Perfil />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}

export default function App() {
  if (!configuracionLista) {
    return (
      <div className="pantalla-centrada">
        <h1>Falta configurar</h1>
        <p>Copia <code>frontend/.env.example</code> como <code>frontend/.env</code>, llena las claves de Supabase y reinicia <code>npm run dev</code>.</p>
      </div>
    )
  }
  return (
    <SesionProvider>
      <BrowserRouter>
        <Rutas />
      </BrowserRouter>
    </SesionProvider>
  )
}
