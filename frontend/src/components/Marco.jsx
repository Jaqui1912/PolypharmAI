import { NavLink, Outlet } from 'react-router'

const SECCIONES = [
  { a: '/', texto: 'Botiquín', icono: '💊' },
  { a: '/escanear', texto: 'Escanear', icono: '📷' },
  { a: '/conciliacion', texto: 'Revisar', icono: '🔍' },
  { a: '/recordatorios', texto: 'Tomas', icono: '⏰' },
  { a: '/perfil', texto: 'Perfil', icono: '👤' },
]

/** Estructura de la app: contenido arriba y navegación fija abajo (móvil primero, RNF-07). */
export default function Marco() {
  return (
    <div className="app">
      <header className="barra-superior">PolyPharmAI</header>
      <main className="contenido"><Outlet /></main>
      <nav className="nav-inferior" aria-label="Secciones">
        {SECCIONES.map((s) => (
          <NavLink key={s.a} to={s.a} end={s.a === '/'}>
            <span aria-hidden="true">{s.icono}</span>
            {s.texto}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
