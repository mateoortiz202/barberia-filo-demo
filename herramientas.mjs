// =====================================================================
// herramientas.mjs — Funciones que la IA puede pedir que se ejecuten
// ("tool calling"). La IA decide CUÁNDO usarlas; el servidor las ejecuta
// y valida todo en agenda.mjs. Así la IA no puede inventar horarios ni
// citas: solo puede pedir y contar lo que la agenda responde.
//
// Formato neutral { nombre, descripcion, parametros (JSON Schema) }:
// cada proveedor lo traduce al formato de su API.
//
// Privacidad: en WhatsApp el número de la persona lo entrega Meta
// (verificado), así que se usa ese y se ignora cualquier otro que diga
// el modelo. En la web el número es solo lo que alguien escribió, por
// eso allí no se puede consultar citas por teléfono: solo las creadas en
// esa misma conversación, o una cita con su código + teléfono.
// =====================================================================
import * as agenda from "./agenda.mjs";
import { fechaLegible, horaLegible, aMinutos } from "./fechas.mjs";
import { log, turnoActual, argumentos, recorte, DETALLE } from "./registro.mjs";

export function definiciones(canal) {
  const pideTelefono = canal !== "whatsapp";
  const telefono = { type: "string", description: "Celular de la persona (10 dígitos)" };
  return [
    {
      nombre: "ver_disponibilidad",
      descripcion: "Horas libres de un día para un servicio, por barbero. Úsala SIEMPRE antes de proponer horarios; nunca inventes disponibilidad.",
      parametros: {
        type: "object",
        properties: {
          fecha: { type: "string", description: "AAAA-MM-DD, copiada del calendario" },
          servicio_id: { type: "string", description: "id del servicio" },
          barbero_id: { type: "string", description: "Opcional: id del barbero si la persona eligió uno" },
        },
        required: ["fecha", "servicio_id"],
      },
    },
    {
      nombre: "agendar_cita",
      descripcion: "Crea la cita. Úsala SOLO después de que la persona confirmó explícitamente servicio, fecha, hora y barbero (o 'cualquiera').",
      parametros: {
        type: "object",
        properties: {
          fecha: { type: "string", description: "AAAA-MM-DD" },
          hora: { type: "string", description: "Hora tal como la dio ver_disponibilidad, ej. \"3:30 p. m.\"" },
          servicio_id: { type: "string" },
          barbero_id: { type: "string", description: "Opcional: omitir si le da igual el barbero" },
          nombre: { type: "string", description: "Nombre de quien va a la cita" },
          ...(pideTelefono && { telefono }),
        },
        required: ["fecha", "hora", "servicio_id", "nombre", ...(pideTelefono ? ["telefono"] : [])],
      },
    },
    {
      nombre: "ver_mis_citas",
      descripcion: pideTelefono
        ? "Citas de esta conversación. Para otra cita hacen falta su código y el celular con que se agendó."
        : "Citas pendientes de esta persona (según su número de WhatsApp).",
      parametros: pideTelefono
        ? { type: "object", properties: { codigo: { type: "string" }, telefono }, required: [] }
        : { type: "object", properties: {}, required: [] },
    },
    {
      nombre: "cancelar_cita",
      descripcion: "Cancela una cita por su código. Úsala solo si la persona lo pidió y confirmó.",
      parametros: {
        type: "object",
        properties: { codigo: { type: "string", description: "Código de la cita, ej. FILO-7K3P" }, ...(pideTelefono && { telefono }) },
        required: ["codigo", ...(pideTelefono ? ["telefono"] : [])],
      },
    },
  ];
}

// Versión corta de una cita para la IA y para la clienta
const resumen = (c) => ({
  codigo: c.codigo,
  cuando: `${fechaLegible(c.fecha)}, ${horaLegible(aMinutos(c.hora))}`,
  servicio: c.servicio,
  precio: c.precio,
  barbero: c.barbero,
  a_nombre_de: c.cliente,
});

// Resumen de una línea del resultado de una herramienta, para los logs
function resumir(nombre, r) {
  if (r.error) return `✖ ${r.error}`;
  if (nombre === "ver_disponibilidad") {
    if (r.abierto === false) return "cerrado ese día";
    return r.por_barbero.map((b) => `${b.barbero}: ${b.horas_libres.length ? `${b.horas_libres.length} horas (${b.horas_libres.slice(0, 3).join(", ")}${b.horas_libres.length > 3 ? "…" : ""})` : "sin horas"}`).join(" | ");
  }
  if (nombre === "agendar_cita") return `✔ ${r.cita.codigo} · ${r.cita.cuando} · ${r.cita.servicio} · ${r.cita.barbero}`;
  if (nombre === "cancelar_cita") return `✔ cancelada ${r.cancelada.codigo}`;
  if (nombre === "ver_mis_citas") return `${r.citas.length} cita(s)${r.citas.length ? ": " + r.citas.map((c) => c.codigo).join(", ") : ""}`;
  return recorte(JSON.stringify(r));
}

// Crea el ejecutor para UNA conversación.
// contexto: { canal: "web"|"whatsapp", telefono?: (verificado, solo WhatsApp), codigos: Set, sesion? }
export function crearEjecutor(contexto) {
  const citasNuevas = []; // para que la web muestre la tarjeta de confirmación
  // Acciones que YA cambiaron la agenda en este turno. Si la IA falla después
  // (ej. Groq saturado), el servidor las confirma sin depender del modelo.
  const acciones = [];

  async function ejecutar(nombre, args = {}) {
    const t0 = Date.now();
    const resultado = await ejecutarHerramienta(nombre, args);
    turnoActual()?.herramientas.push(resultado.error ? `${nombre}✖` : nombre);
    log("herramienta", `${nombre} ${argumentos(args)} → ${resumir(nombre, resultado)} (${Date.now() - t0} ms)`);
    if (DETALLE) log("herramienta", `  resultado completo: ${JSON.stringify(resultado)}`);
    return resultado;
  }

  async function ejecutarHerramienta(nombre, args) {
    const telVerificado = contexto.canal === "whatsapp" ? contexto.telefono : null;
    try {
      switch (nombre) {
        case "ver_disponibilidad": {
          const r = agenda.horasLibres(args.fecha, args.servicio_id, args.barbero_id || undefined);
          if (!r.abierto) return { fecha: fechaLegible(args.fecha), abierto: false, nota: "Ese día la barbería está cerrada." };
          // Se recuerda en la sesión para reconocer después un "sí" sin la IA (confirmacion.mjs)
          if (contexto.sesion) {
            contexto.sesion.ultimaConsulta = {
              fecha: r.fecha, servicio_id: args.servicio_id, barbero_id: args.barbero_id || undefined,
              libres: r.barberos.map((b) => ({ id: b.id, nombre: b.nombre, horas: b.horas })),
            };
          }
          return {
            fecha: fechaLegible(r.fecha),
            servicio: agenda.servicio(args.servicio_id).nombre,
            // Horas ya en formato colombiano: el modelo solo las copia (no convierte 24 h)
            por_barbero: r.barberos.map((b) => ({ barbero_id: b.id, barbero: b.nombre, horas_libres: b.horas.map((h) => horaLegible(aMinutos(h))) })),
            nota: r.barberos.every((b) => !b.horas.length) ? "No quedan horas libres ese día para ese servicio." : undefined,
          };
        }
        case "agendar_cita": {
          const cita = agenda.reservar({
            fecha: args.fecha, hora: args.hora, servicioId: args.servicio_id, barberoId: args.barbero_id || undefined,
            nombre: args.nombre, telefono: telVerificado ?? args.telefono, canal: contexto.canal,
          });
          contexto.codigos.add(cita.codigo);
          citasNuevas.push(cita);
          acciones.push(`Listo, quedó agendada tu cita: ${resumen(cita).servicio} el ${resumen(cita).cuando} con ${cita.barbero}. Tu código es *${cita.codigo}*.`);
          return { ok: true, cita: resumen(cita), recordatorio: "Dale el código a la persona; lo necesita para cancelar o cambiar." };
        }
        case "ver_mis_citas": {
          if (telVerificado) return { citas: agenda.citasPendientes(telVerificado).map(resumen) };
          const propias = [...contexto.codigos].map(agenda.citaPorCodigo).filter((c) => c?.estado === "confirmada");
          if (args.codigo) {
            const c = agenda.citaPorCodigo(args.codigo);
            if (c && c.telefono === agenda.normalizarTelefono(args.telefono) && !propias.some((p) => p.codigo === c.codigo)) propias.push(c);
          }
          return { citas: propias.map(resumen), nota: propias.length ? undefined : "No hay citas de esta conversación. Para otra cita pide el código y el celular." };
        }
        case "cancelar_cita": {
          const c = agenda.cancelar(args.codigo, telVerificado ?? args.telefono);
          acciones.push(`Listo, cancelé tu cita *${c.codigo}* (${resumen(c).servicio}, ${resumen(c).cuando}).`);
          return { ok: true, cancelada: resumen(c) };
        }
        default:
          return { error: `Herramienta desconocida: ${nombre}` };
      }
    } catch (err) {
      // Errores de la agenda (horario ocupado, fecha inválida...) vuelven a la
      // IA como texto para que se los explique a la persona.
      if (err.esDeAgenda) return { error: err.message };
      throw err;
    }
  }

  return { ejecutar, citasNuevas, acciones };
}
