# Barbería Filo: agenda con IA por web y WhatsApp

Demo de un negocio ficticio. Los clientes reservan desde la página (formulario o chat con **Nico**, el asistente de IA) o por **WhatsApp**. Las tres vías comparten una sola agenda, y el barbero la ve en un panel que se actualiza solo.

## Qué incluye
- **Página web** (`/`): interactiva y sin librerías salvo Three.js.
  - **Inicio:** pasas la "máquina" por el pelo y aparece el corte terminado.
  - **Servicios:** se eligen con guardas que muestran el resultado, con precio y duración en contadores.
  - **Barberos:** cada uno reacciona al tocarlo.
  - **Cupos:** línea del día con los cupos libres reales; al tocar uno se abre Nico con la cita propuesta.
  - **Barrio 3D:** el local con la luz según la hora de Medellín.
  - Archivos: `public/index.html`, `pagina.js`, `pagina.css`, `ilustra.js` (personajes SVG) y `barrio.js`.
- **Versión sencilla** (`/sencilla/`): la página anterior, más simple, con reserva en 4 pasos (servicio → barbero → día y hora → datos).
- **Chat con IA** en la web: consulta la disponibilidad real, propone horas, confirma y agenda. También muestra y cancela citas.
- **WhatsApp** (`/webhook`): el mismo asistente sobre la WhatsApp Cloud API de Meta. Usa el número verificado por Meta para saber quién escribe.
- **Panel del barbero** (`/panel.html`, con clave): línea de tiempo por barbero, colores por canal, citas nuevas resaltadas e ingresos estimados.
- **Simulador de WhatsApp** (`/simulador.html`, solo local): para probar sin cuenta de Meta.

## Ejecutar
```bash
cp .env.example .env     # pon GROQ_API_KEY (gratis en console.groq.com) y PANEL_CLAVE
npm install
npm start                # http://localhost:3000
npm test                 # pruebas de agenda y herramientas (sin IA ni red)
```
Requiere Node 22.13 o más reciente: usa `node:sqlite` y no necesita base de datos externa.

## Cómo funciona
- `negocio.json`: servicios, precios, duraciones, barberos, días y horario. **Para otro cliente se cambia solo este archivo.**
- `agenda.mjs`: SQLite. Las reservas van en una transacción, así que no hay choques aunque dos personas reserven a la vez. Maneja bloques de 15 min, 30 min de anticipación mínima, hasta 30 días hacia adelante y máximo 3 citas pendientes por número.
- `herramientas.mjs`: las 4 herramientas de la IA (`ver_disponibilidad`, `agendar_cita`, `ver_mis_citas`, `cancelar_cita`). La IA no inventa horas: solo ofrece las que devuelve la agenda.
- `prompt.mjs`: instrucciones de Nico, con un calendario ya calculado para que "mañana" o "el viernes" no fallen.
- `proveedores/`: Groq (por defecto, con modelo de respaldo si se agota la cuota diaria), Claude o simulado.
- `whatsapp.mjs`: verificación del webhook, firma HMAC (`X-Hub-Signature-256`), mensajes sin duplicados y envío.

## Seguridad y privacidad
- En WhatsApp, el teléfono es el que verifica Meta, nunca el que diga el modelo.
- En la web nadie puede ver las citas de otra persona por número de teléfono. Para eso hacen falta el código **y** el celular.
- Cancelar exige que el teléfono coincida. El panel muestra los teléfonos enmascarados (···1234).
- Hay límites por IP, por número de WhatsApp y diarios. La página no usa `innerHTML` con textos de la IA.
- Si la IA falla después de agendar o cancelar, el servidor confirma lo hecho sin depender del modelo.

## Conectar WhatsApp real (resumen)
1. Crear una app en developers.facebook.com con el producto WhatsApp. El número de prueba admite hasta 5 destinatarios verificados.
2. En `.env`: `WA_TOKEN`, `WA_PHONE_NUMBER_ID`, `WA_APP_SECRET` y un `WA_VERIFY_TOKEN` inventado.
3. Configurar el webhook en `https://TU-DOMINIO/webhook` con ese verify token y suscribirse a `messages`.
