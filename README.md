# PolyPharmAI

**Expediente de medicación personal para pacientes crónicos.** Toma una foto de tu receta, revisa lo que la IA leyó y comprueba si una receta nueva se repite o interactúa con lo que ya tomas.

> **Prototipo académico y solo informativo.** No diagnostica, no receta y no recomienda marcas ni sustituciones. No sustituye la consulta con un médico o farmacéutico. No subas recetas ni datos de salud reales de personas: usa ejemplos.


## ¿Qué problema resuelve?

Quien vive con una enfermedad crónica suele tomar varios medicamentos recetados por distintos médicos. Los nombres comerciales cambian de una marca a otra y es fácil repetir un mismo principio activo sin darse cuenta, o combinar medicamentos que interactúan. Además, las bases de datos internacionales no siempre reconocen los nombres comerciales mexicanos, por eso PolyPharmAI se apoya en un catálogo local basado en el Padrón de Registros Sanitarios de COFEPRIS.

## Qué hace

1. **Lee la receta** a partir de una foto con IA (Gemini Flash) y devuelve los datos en formato estructurado.
2. **La compara con el catálogo local** y marca cada medicamento con un semáforo: verde, amarillo o rojo. Lo que no reconoce se guarda como *No verificado*.
3. **Siempre pide confirmación:** la persona revisa los datos junto a la foto y los corrige antes de guardar. La IA nunca guarda sola.
4. **Organiza el botiquín** (tratamiento de base) y las recetas temporales.
5. **Revisa duplicidades e interacciones** de una receta temporal contra el botiquín, mostrando el texto de la fuente oficial. No asigna severidad propia.
6. **Recordatorios simulados** de toma y un **resumen en PDF** para llevar a la consulta.

**Privacidad:** la imagen de la receta es temporal y se elimina al confirmar o cancelar; cada paciente solo puede ver sus propios datos (reglas RLS en la base de datos) y la persona puede borrar su cuenta y todos sus datos.

## Tecnologías

| Capa | Tecnología |
|---|---|
| Frontend | React + Vite + React Router |
| Backend | Node.js + Express |
| Base de datos, sesión e imágenes | Supabase (PostgreSQL, Auth, Storage) |
| Lectura de recetas | Gemini Flash (SDK `@google/genai`) |
| Datos de referencia | JSON locales: catálogo e interacciones |

## Cómo ejecutarlo

**Requisitos:** [Node.js](https://nodejs.org) 20 o superior, una cuenta gratuita de [Supabase](https://supabase.com) y, opcionalmente, una API key de [Google AI Studio](https://aistudio.google.com/apikey). Sin ella, la app usa una lectura de demostración.

**1. Supabase** (una sola vez): crea un proyecto, pega el contenido de `supabase/schema.sql` en **SQL Editor** y ejecútalo. Después copia de **Project Settings > API** la URL y las claves pública (*anon*) y secreta (*service_role*).

**2. Backend**
```bash
cd backend
npm install
cp .env.example .env      # en Windows: copy .env.example .env
# llena las variables del .env
npm run dev               # http://localhost:3000/api/salud
```

**3. Frontend** (en otra terminal)
```bash
cd frontend
npm install
cp .env.example .env      # llena VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY
npm run dev               # http://localhost:5173
```

**4. Pruebas automáticas**
```bash
cd backend
npm test
```



```
polypharmai/
├── backend/        API REST (Express). Un módulo por área; ingesta y conciliación separadas
│   ├── src/data/   catálogo, interacciones y lectura de respaldo (JSON)
│   └── test/       pruebas automáticas
├── frontend/       app React (una pantalla por sección)
├── supabase/       schema.sql: tablas, reglas de privacidad (RLS) y bucket de imágenes
└── docs/           API, pendientes, guía del equipo y colección de Postman
```
