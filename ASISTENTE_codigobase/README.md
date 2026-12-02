# Asistente IA adaptable

Este directorio contiene una copia modular y configurable del motor de chat de Cosecha Directa para integrarlo en otra aplicación Node.js/Express. Está separado de `server.js` y no modifica las rutas ni vistas actuales.

## Qué incluye

- `assistant-engine.js`: ruta Express configurable, validación de mensaje e historial, integración con Gemini 3.5 Flash-Lite y fallback local.
- `sqlite-context.example.js`: adaptador de ejemplo para el esquema SQLite de este proyecto, con consultas parametrizadas y filtrado por rol/usuario.
- `assistant-widget.html`: estructura del componente web.
- `assistant-widget.js`: comportamiento del chat, historial compatible con Gemini, estados de carga/error y renderizado de texto seguro.
- `assistant-widget.css`: estilos aislados mediante variables CSS personalizables.
- `.env.example`: variables de ejemplo. No contiene credenciales reales.

## Requisitos

- Node.js compatible con CommonJS.
- Una app Express y su autenticación/sesiones ya configuradas.
- `@google/generative-ai` para habilitar Gemini.
- `dotenv` si se cargará la configuración desde `.env`.
- `express-session` si la aplicación anfitriona aún no tiene sesiones configuradas.
- Una función de backend que entregue únicamente el contexto permitido para el usuario.
- Para usar el adaptador SQLite de ejemplo: `sqlite3` y una base con las tablas/columnas que consulta `sqlite-context.example.js`; adapta esas consultas si el esquema de destino es distinto.

Instala en el proyecto destino lo que no tenga:

```bash
npm install express express-session dotenv @google/generative-ai
```

Para SQLite:

```bash
npm install sqlite3
```

El paquete `express` ya debe existir en la aplicación que monta las rutas.

## Integración mínima en Express

Copiar los archivos de este directorio a una carpeta del proyecto destino, por ejemplo `src/assistant/`. En el servidor destino:

```js
require("dotenv").config();
const express = require("express");
const { mountAssistant } = require("./src/assistant/assistant-engine");

const app = express();
app.use(express.json({ limit: "64kb" }));
app.use(express.urlencoded({ extended: true }));
app.use(require("express-session")({
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" }
}));

const requireLogin = (req, res, next) => {
  if (!req.session || !req.session.user) {
    return res.status(401).json({ error: "Debes iniciar sesión." });
  }
  next();
};

mountAssistant(app, {
  authenticate: requireLogin,
  loadContext: async ({ user, message }) => {
    // Reemplazar por el adaptador de la base/contexto del proyecto destino.
    return { facts: [] };
  },
  assistantName: "Asistente de mi aplicación",
  personality: "Habla en español, de forma clara, cercana y breve.",
  modelName: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite"
});
```

Este directorio es una plantilla modular y todavía no está conectado a las rutas o vistas de la aplicación principal. Su `package.json` local mantiene el motor en CommonJS (`require`/`module.exports`) sin cambiar el formato ES Modules de la aplicación principal. Desde un módulo ES, cárgalo con `createRequire`:

```js
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { mountAssistant } = require("./ASISTENTE_codigobase/assistant-engine.js");
```

No reemplaces las rutas existentes para probarlo.

La función `loadContext` es obligatoria. Debe consultar la base del sistema y retornar un objeto serializable; puede usar SQLite, PostgreSQL, una API u otra fuente. No se debe aceptar desde `message` o el navegador la ruta del archivo DB, el usuario dueño de los datos, el rol ni SQL arbitrario.

Si la autenticación del proyecto redirige a una página HTML cuando falla, crea un middleware para esta ruta que devuelva JSON `401`, como el ejemplo. La ruta final es `POST /api/chat`. Se puede cambiar con `path: "/api/otra-ruta"`.

## Usar el adaptador SQLite de muestra

El adaptador del ejemplo corresponde al esquema de Cosecha Directa. Una vez copiado:

```js
const sqlite3 = require("sqlite3").verbose();
const { loadAgricultureContext } = require("./src/assistant/sqlite-context.example");
const db = new sqlite3.Database("./db/database.sqlite");

mountAssistant(app, {
  authenticate: requireLogin,
  loadContext: ({ user }) => loadAgricultureContext({ db, user, limit: 50 }),
  assistantName: "Asistente de operaciones",
  personality: "Habla en español con tono cercano, natural y conciso."
});
```

El ejemplo consulta inventario, estados de facturas, tokens, compras y auditoría. Los registros de facturas/compras/tokens se filtran al usuario autenticado salvo que el rol sea `admin`; la auditoría solo se consulta para administradores. Ajustar sus SQL a las tablas/columnas de la nueva aplicación. Los errores SQLite se propagan para no confundir un fallo con una tabla vacía.

Para otra base de datos, no se requiere cambiar el motor conversacional: implementar `loadContext({ user, message })` para el esquema nuevo y devolver el contexto apropiado.

## Variables de entorno

Copiar `.env.example` al `.env` del proyecto destino y configurar:

- `GEMINI_API_KEY`: clave privada de Google AI; si queda vacía, se activa el fallback local. Mantén el valor vacío en `.env.example` y configura la clave real únicamente en el entorno local/servidor.
- `GEMINI_MODEL`: modelo a solicitar; por defecto, `gemini-3.5-flash-lite`, igual que la configuración actual del proyecto principal.
- `SESSION_SECRET`: secreto largo y aleatorio requerido por la sesión de la app anfitriona.

No enviar la API key al navegador, no incluirla en archivos públicos y no guardarla en Git. La llamada al proveedor transmite el prompt, el mensaje, el historial y los datos incluidos en el contexto. Minimizar y autorizar ese contexto.

## Personalización de personalidad

Editar `personality` al montar el motor. Definir características comprobables: variante del idioma, formalidad, vocabulario que puede/no puede utilizar, longitud y actitud. No incluir secretos ni sustituir controles de acceso con instrucciones al modelo. El fallback no usa el modelo ni obedece esta personalidad.

Ejemplo:

```js
personality: [
  "Responde en español latinoamericano.",
  "Sé profesional y cálido; usa expresiones coloquiales con moderación.",
  "Explica los tecnicismos brevemente y no repitas saludos."
].join(" ")
```

## Integración en HTML/EJS

Copiar el contenido de `assistant-widget.html` al layout o vista donde deba aparecer el asistente. Cambiar título, bienvenida y endpoint. Cargar los recursos desde rutas públicas:

```html
<link rel="stylesheet" href="/assistant/assistant-widget.css">
<script defer src="/assistant/assistant-widget.js"></script>
```

Por ejemplo, colocar los archivos CSS/JS en `public/assistant/`. No cargar simultáneamente otra implementación que defina funciones globales `sendMessage` o `toggleChat`.

El estilo se adapta mediante custom properties CSS (`--assistant-accent`, `--assistant-surface`, `--assistant-text`, etc.). Se puede reemplazar el CSS entero sin cambiar el protocolo del backend.

## Contrato del endpoint

Petición:

```http
POST /api/chat
Content-Type: application/json
Cookie: sesión de la aplicación
```

```json
{
  "message": "¿Qué información está disponible?",
  "history": [
    { "role": "user", "parts": [{ "text": "Hola" }] },
    { "role": "model", "parts": [{ "text": "¡Hola! ¿En qué te ayudo?" }] }
  ]
}
```

El historial contiene turnos anteriores. El mensaje actual se manda por separado y no debe repetirse dentro de `history`. Éxito:

```json
{ "reply": "..." }
```

Estados usados: `400` entrada inválida, `401` sesión ausente, `502` error del proveedor/respuesta inválida y `500` error interno/contexto. La ruta limita el mensaje a 4000 caracteres y el historial a 20 mensajes previos.

## Opciones del motor

| Opción | Uso |
|---|---|
| `authenticate` | Middleware de autenticación de la aplicación anfitriona |
| `getUser(req)` | Obtiene la identidad desde la sesión; nunca del body del usuario |
| `loadContext({ user, message })` | Consulta y filtra datos para el prompt |
| `path` | Ruta POST, por defecto `/api/chat` |
| `apiKey` | Clave Gemini; por defecto lee `GEMINI_API_KEY` |
| `modelName` | Modelo Gemini; por defecto `GEMINI_MODEL` o `gemini-3.5-flash-lite` |
| `assistantName` | Identidad que se inyecta en las instrucciones |
| `personality` | Reglas de vocabulario, tono y formato |
| `generateReply` | Adaptador opcional para usar otro modelo o proveedor |
| `fallback` | Respuesta de respaldo cuando no hay clave configurada |
| `useEmoji` | Prefija un emoji categórico si está activado (por defecto sí) |
| `logger` | Logger compatible con `error(message, error)` |

Para usar otro proveedor, pasar un `generateReply({ message, history, systemInstruction, user, context })` que resuelva con texto. Si el proveedor tiene otro formato de historial, convertirlo dentro del adaptador.

## Seguridad y límites

- El motor no da al modelo acceso directo a SQLite ni al sistema de archivos: solo recibe el resultado retornado por `loadContext`.
- No construyas rutas de DB desde entrada del usuario ni permitas que el modelo genere/ejecute SQL.
- Aplica autorización en las consultas de contexto; el prompt no es un control de permisos.
- El historial recibido por el cliente puede ser manipulado; validarlo y limitarlo. Si hace falta integridad fuerte, conservarlo en el servidor.
- Configura límites de body, protección CSRF adecuada a la app, cookies de sesión seguras en producción y rate limiting.
- `assistant-widget.js` renderiza mensajes con `textContent`, no HTML.
- La app anfitriona debe usar HTTPS en producción y manejar correctamente sesiones.
- El modo local es una respuesta determinista por palabras clave, no una IA.
- El chat no ejecuta acciones de escritura; para agregar acciones, deben diseñarse como herramientas server-side separadas, con permisos y confirmación explícitos.

## Elementos necesarios para un asistente funcional

- **Proveedor y modelo:** configura `GEMINI_API_KEY` solo en el servidor y usa un `GEMINI_MODEL` disponible para esa clave. El valor predeterminado de esta plantilla coincide con el configurado en la aplicación principal; se puede cambiar mediante entorno sin editar el motor.
- **Autenticación:** configura sesiones y protege la ruta. El motor también exige que la solicitud tenga un usuario autenticado.
- **Contexto autorizado:** implementa `loadContext({ user, message })` para consultar solo datos permitidos. El adaptador SQLite incluido es un ejemplo de otro esquema y debe adaptarse antes de conectarlo a otra base.
- **Interfaz:** incorpora el HTML del widget y sirve su CSS y JavaScript desde una ruta pública.
- **Configuración y operación:** habilita JSON en Express, carga variables de entorno en el servidor, usa HTTPS en producción y verifica permisos, manejo de errores y fallback antes del despliegue.

Configurar el nombre del modelo por sí solo no habilita respuestas generativas: sin `GEMINI_API_KEY`, el motor utiliza el fallback local. Verifica la disponibilidad del identificador de modelo en la documentación vigente de Google antes de desplegar.

## Verificación rápida

1. Abrir la app y comprobar que el botón abre y cierra el panel.
2. Enviar texto y comprobar que el backend recibe JSON.
3. Sin sesión, comprobar que la respuesta sea `401`.
4. Sin API key, comprobar que el fallback se identifica como modo local.
5. Con API key, verificar una pregunta y una pregunta de seguimiento.
6. Confirmar que el mensaje actual no se repite en el historial.
7. Probar texto que contenga etiquetas HTML; debe verse como texto.
8. Comprobar que el usuario normal no recibe registros de otras cuentas.
9. Provocar un error SQLite y verificar que se informa como error, no como lista vacía.
10. Probar en móvil que el panel no se salga del viewport y que entrada/cierre sigan accesibles.

## Qué se adaptó respecto al asistente original

- Se conservó Express, Gemini, el chat de consulta contextual, la personalidad configurable, los emojis y un fallback local; el modelo predeterminado se actualizó a `gemini-3.5-flash-lite` para coincidir con la aplicación principal.
- Se separaron el proveedor, la ruta, el contexto SQLite y el widget visual para que se puedan reemplazar independientemente.
- El historial usa el formato `user`/`model` con `parts`, y el mensaje presente no se duplica.
- Se añadieron límites de entrada, fallos explícitos de SQLite, filtrado por usuario/rol en el adaptador de ejemplo y renderizado seguro en el navegador.
- No se copia el dashboard, sus datos ni estilos particulares; el CSS del widget puede tematizarse mediante variables.
