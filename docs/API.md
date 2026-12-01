# API de PolyPharmAI (Fase 2)

Todas las rutas privadas exigen el encabezado `Authorization: Bearer <token de Supabase Auth>`. Sin sesión válida responden `401`.

Los errores tienen siempre la forma `{ "error": "mensaje en lenguaje llano" }`.

| Método | Ruta | Función | Requisitos / Fase |
|---|---|---|---|
| GET | `/api/salud` | Comprueba que el servidor está arriba (sin sesión) | Base |
| POST | `/api/auth/registro` | Crea el perfil y guarda el consentimiento expreso | RF-01 (LFPDPPP) |
| GET | `/api/perfil` | Perfil y condiciones declaradas | RF-02 |
| PUT | `/api/perfil` | Actualiza las condiciones de salud | RF-02 |
| POST | `/api/recetas/extraer` | Extracción multimodal directa con Gemini Flash (Structured JSON) | Fase 2 - Tarea 3 |
| POST | `/api/recetas/leer` | Imagen a JSON estructurado, subida temporal y normalización | RF-03 a RF-05, RF-07 |
| POST | `/api/recetas/confirmar` | Guarda lo validado (HITL) y elimina la imagen privada | RF-06, RF-07, RF-10, RNF-01 |
| POST | `/api/recetas/descartar` | Cancela una lectura: borra la imagen y la lectura de inmediato | RNF-01 |
| GET | `/api/catalogo/buscar?q=` | Búsqueda manual en el Catálogo Oficial COFEPRIS | RF-05, RF-09 |
| POST | `/api/catalogo/normalizar` | Mapeo contra Catálogo COFEPRIS y asignación de estado ("Verificado" / "No Verificado") | Fase 2 - Tarea 4 |
| GET | `/api/botiquin` | Lista el botiquín crónico y recetas temporales activas (con métricas de inventario) | RF-08 |
| POST | `/api/botiquin/ia-inventario` | Control de inventario con IA (Function Calling): existencias, surtidos, tomas y duración | Inventario IA |
| PATCH | `/api/botiquin/:id` | Edita o ajusta un medicamento e inventario (`sumar_unidades`, `descontar_toma`) | RF-08 |
| DELETE | `/api/botiquin/:id` | Da de baja lógica un medicamento | RF-08 |
| POST | `/api/conciliacion` | Cruza recetas temporales contra botiquín base (duplicidades e interacciones curadas) | Fase 2 - Tarea 5 |
| GET | `/api/recordatorios` | Lista los recordatorios programados | RF-12 |
| POST | `/api/recordatorios` | Crea un recordatorio con horario | RF-12 |
| PATCH | `/api/recordatorios/:id/tomado` | Registra una toma y descuenta la dosis del inventario | RF-12 |
| GET | `/api/resumen/pdf` | Genera resumen descargable en PDF para la consulta médica | RF-13 |
| DELETE | `/api/cuenta` | Ejercicio de Derecho al Olvido (borra cuenta y todos los datos) | RF-14 (LFPDPPP) |

---

## Detalle de Entregables de la Fase 2

### 1. Inserción de Catálogo COFEPRIS (30+ Fármacos)
- **Base de datos relacional:** `principios_activos`, `catalogo_medicamentos` y tabla intermedia `medicamento_principios` con relaciones N a N.
- **Compuestos combinados incluidos:**
  - `Amoxiclav` (Amoxicilina + Ácido clavulánico)
  - `Micardis Plus` (Telmisartán + Hidroclorotiazida)
  - `Buscapina Compositum` (Butilhioscina + Metamizol sódico)
- **Script SQL:** [supabase/catalogo_cofepris.sql](file:///c:/Users/naybe/Downloads/polypharmai-integrado/supabase/catalogo_cofepris.sql)
- **Cargador automatizado:** `npm run db:cargar-catalogo`

### 2. Tabla de Interacciones Curadas (19 Pares)
- **Archivo curado:** [backend/src/data/interacciones.json](file:///c:/Users/naybe/Downloads/polypharmai-integrado/backend/src/data/interacciones.json)
- **Criterio regulatorio:** Texto literal de fuentes oficiales (OpenFDA, Monografías FDA, Prospectos COFEPRIS), con sección y fecha de consulta. Sin calificaciones de severidad subjetivas para prevenir reclasificación como SaMD (Dispositivo Médico).

### 3. Pipeline de Extracción y Control de Inventario con Gemini Flash
- **Ruta de extracción:** `POST /api/recetas/extraer`
- **Ruta de control de inventario IA:** `POST /api/botiquin/ia-inventario` (usa Function Calling de Gemini con `consultar_estado_inventario`, `registrar_surtido_pastillas` y `registrar_consumo_o_ajuste`)
- **JSON Schema de extracción:**
```json
{
  "medicamento": "Glucophage",
  "principio_activo_inferido": "Metformina",
  "concentracion": "850 mg",
  "forma_farmaceutica": "Tabletas",
  "dosis": "1 tableta",
  "frecuencia": "cada 12 horas",
  "duracion": "continuo",
  "cantidad_total": 30,
  "unidad_inventario": "tabletas",
  "dosis_por_toma": 1,
  "tomas_por_dia": 2,
  "dias_tratamiento_estimados": 15,
  "confianza_lectura": "alta",
  "legibilidad": "alta"
}
```

### 4. Motor de Normalización y Búsqueda Local
- **Ruta:** `POST /api/catalogo/normalizar`
- **Cuerpo:**
```json
{
  "medicamentos": [
    {
      "medicamento": "Amoxiclav",
      "concentracion": "875 mg / 125 mg",
      "confianza_lectura": "alta"
    },
    {
      "medicamento": "Sustancia Desconocida 500mg",
      "confianza_lectura": "baja"
    }
  ]
}
```
- **Respuesta:** Asignación explícita de `estado_verificacion`: `"Verificado"` (verde) o `"No Verificado"` (amarillo o rojo con motivo detallado).

### 5. Motor de Conciliación Farmacológica
- **Ruta:** `POST /api/conciliacion`
- **Cuerpo en Modo Simulación Directa:**
```json
{
  "base": [
    { "nombre": "Coumadin", "denominacion_generica": "Warfarina", "principios_activos": ["warfarina"] }
  ],
  "temporales": [
    { "nombre": "Advil", "denominacion_generica": "Ibuprofeno", "principios_activos": ["ibuprofeno"] }
  ]
}
```
- **Respuesta:** Arreglo `avisos_informativos`, `duplicidades`, `interacciones`, y aviso legal neutro (Art. 225 LGS).
