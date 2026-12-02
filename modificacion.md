# Comandos del servidor

npm run dev
## Cerrar todas las instancias de Node.js

Get-Process node -ErrorAction SilentlyContinue | Stop-Process -Force

## Reiniciar el servidor

Cierra todas las instancias y vuelve a arrancar el servidor:

```powershell
Get-Process node -ErrorAction SilentlyContinue | Stop-Process -Force; npm run dev
```

Para reiniciar solamente la ejecución activa de `npm run dev`, pulsa `Ctrl+C` y después ejecuta:

```powershell
npm run dev
```

## Pendientes

9. [CORREGIDO] La credencial única del módulo profesional es opcional y no bloquea el avance ni se muestra como campo pendiente cuando está vacía.

10. [CORREGIDO] El renglón de antecedentes en la institución policial anterior permite adjuntar un respaldo PDF, PNG, JPG o JPEG, con vista previa protegida en el expediente.

11. [CORREGIDO] La barra calcula el avance sobre un conjunto estable de campos aplicables, incluye los archivos obligatorios y no considera la credencial única opcional.

12. [CORREGIDO] La fecha de ingreso a la administración pública admite escritura por día, mes y año (DD/MM/AAAA) o selección con el calendario. El servidor calcula los años completos y la corrección queda aislada de los cálculos automáticos de función policial, cursos y formación académica.

13. [CORREGIDO] Se agregó el asistente virtual en el dashboard y las demás secciones de gestión. La tarjeta se puede mover desde la barra superior o con las flechas del teclado; el chat se habilita cuando se configura la integración.

14. [CORREGIDO] Se preparó el chat del asistente virtual para Gemini siguiendo el motor y contrato de `ASISTENTE_codigobase`. La llamada se realiza desde un endpoint autenticado del servidor y la clave se lee desde `.env`. Se valida el historial y Gemini recibe únicamente contexto autorizado según la consulta; no se envían identificadores, datos sensibles ni documentos.

16. [CORREGIDO] Se habilitó el contexto de solo lectura del asistente para identificar quiénes tienen información pendiente, qué módulos faltan, su cargo/rango y datos laborales autorizados. Está disponible para cualquier usuario autenticado; no permite modificar registros ni revela el contenido de módulos personales, médicos, familiares o académicos.

17. [CORREGIDO] El asistente puede responder también el total de oficiales y las alertas de expedientes incompletos y vencimientos. Las alertas documentales se comparten solo como conteos por estado y, si corresponde, nombre/cargo/estatus del oficial afectado; no se envían nombres de documentos ni fechas de vencimiento.

18. [CORREGIDO] Se modernizó el diseño de la tarjeta del asistente virtual en todas las secciones: mayor contraste y tamaño de texto, burbujas más legibles, encabezado renovado, área de escritura destacada y ajustes para pantallas móviles.

19. [CORREGIDO] Se reemplazó el estado técnico «Clave configurada» por «Aquí para ayudarte» y un mensaje cálido, manteniendo la aclaración de que Gemini se verifica al enviar cada consulta.

20. [CORREGIDO] Se ordenó el formato de respuesta del asistente: listados numerados con datos y módulos pendientes en líneas separadas, redacción breve en texto plano y saltos de línea visibles en las burbujas del chat.

15. [CORREGIDO] Se definió una personalidad cálida, animada y profesional para el asistente virtual, con uso ocasional y contextual de emojis.

20. total fechas en otra instituciones policiales... poner totalizador 



































