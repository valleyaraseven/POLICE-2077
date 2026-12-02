// ============================================================
// server.js — Punto de entrada de la aplicación
// Importa app.js y arranca el servidor HTTP.
// Separar server.js de app.js facilita pruebas unitarias.
// ============================================================

import app        from './app.js';
import { GEMINI_API_KEY, GEMINI_MODEL, PORT } from './config/env.js';
import { verifyGeminiApi } from './utils/geminiApiStatus.js';

const server = app.listen(PORT, () => {
  console.log(`Servidor activo en http://localhost:${PORT}`);

  if (!GEMINI_API_KEY) {
    console.warn('Gemini API no verificada: GEMINI_API_KEY no está configurada.');
    return;
  }

  verifyGeminiApi({ apiKey: GEMINI_API_KEY, model: GEMINI_MODEL })
    .then(({ active, status }) => {
      if (active) {
        console.log(`Gemini API verificada y activa (modelo: ${GEMINI_MODEL}).`);
      } else {
        console.warn(`Gemini API no verificada: HTTP ${status}. Revisa la clave, sus permisos y GEMINI_MODEL.`);
      }
    })
    .catch((error) => {
      const reason = error.name === 'TimeoutError'
        ? 'se agotó el tiempo de espera'
        : 'no se pudo conectar con Google';
      console.warn(`Gemini API no verificada: ${reason}. Revisa la conexión y la configuración.`);
    });
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`El puerto ${PORT} ya está en uso.`);
    console.error(`Abre http://localhost:${PORT} o detén el proceso existente antes de iniciar otro servidor.`);
    process.exitCode = 1;
    return;
  }

  console.error('No se pudo iniciar el servidor:', error);
  process.exitCode = 1;
});

process.on('SIGINT', () => server.close(() => process.exit(0)));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
