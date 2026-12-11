// Pruebas de la agenda y de las herramientas de la IA (sin IA, sin red).
// Ejecutar: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

// "Ahora" fijo: lunes 7 de diciembre de 2026, 10:00 a. m. (Colombia)
process.env.AHORA_PRUEBA = "2026-12-07T10:00";
process.env.SEMILLA_DEMO = "0";
process.env.LOG_ARCHIVO = "0"; // las pruebas no escriben en data/registro.log

const agenda = await import("../agenda.mjs");
const { crearEjecutor } = await import("../herramientas.mjs");
const datos = JSON.parse(fs.readFileSync(new URL("../negocio.json", import.meta.url), "utf8"));
agenda.iniciarAgenda(datos, ":memory:");

const base = { fecha: "2026-12-08", servicioId: "corte", nombre: "Carlos Pérez", telefono: "300 111 2233", canal: "web" };

test("teléfonos colombianos se normalizan", () => {
  assert.equal(agenda.normalizarTelefono("300 111 2233"), "573001112233");
  assert.equal(agenda.normalizarTelefono("+57 300-111-2233"), "573001112233");
  assert.equal(agenda.normalizarTelefono("12345"), null);
});

test("hoy no ofrece horas pasadas ni con menos de 30 min de anticipación", () => {
  const r = agenda.horasLibres("2026-12-07", "corte");
  for (const b of r.barberos) assert.ok(b.horas.every((h) => h >= "10:30"), `${b.nombre}: ${b.horas[0]}`);
});

test("domingo cerrado y días de cada barbero", () => {
  assert.equal(agenda.horasLibres("2026-12-13", "corte").abierto, false); // domingo
  const lunes = agenda.horasLibres("2026-12-07", "corte").barberos.map((b) => b.id);
  assert.ok(!lunes.includes("camilo"), "Camilo no trabaja los lunes");
});

test("el servicio debe caber antes del cierre", () => {
  const r = agenda.horasLibres("2026-12-08", "corte-barba", "andres"); // 60 min, cierra 19:00
  assert.equal(r.barberos[0].horas.at(-1), "18:00");
});

test("reservar y no permitir choques con el mismo barbero", () => {
  const c = agenda.reservar({ ...base, hora: "15:00", barberoId: "andres" });
  assert.match(c.codigo, /^FILO-[A-Z2-9]{4}$/);
  assert.equal(c.hora_fin, "15:30");
  assert.throws(() => agenda.reservar({ ...base, telefono: "3002223344", hora: "15:15", barberoId: "andres" }), /no está disponible/);
  // otro barbero a la misma hora sí
  const otro = agenda.reservar({ ...base, telefono: "3002223344", hora: "15:15", barberoId: "julian" });
  assert.equal(otro.barbero, "Julián");
});

test("sin barbero elegido asigna uno libre", () => {
  const c = agenda.reservar({ ...base, telefono: "3005556677", hora: "15:00" });
  assert.notEqual(c.barbero_id, "andres"); // Andrés ya está ocupado a las 15:00
});

test("validaciones: fecha pasada, hora rara, nombre y teléfono", () => {
  assert.throws(() => agenda.reservar({ ...base, fecha: "2026-12-01", hora: "10:00" }), /ya pasó/);
  assert.throws(() => agenda.reservar({ ...base, hora: "10:07" }), /Hora inválida/);
  assert.throws(() => agenda.reservar({ ...base, hora: "11:00", nombre: "<b>" }), /nombre/);
  assert.throws(() => agenda.reservar({ ...base, hora: "11:00", telefono: "123" }), /celular/);
  assert.throws(() => agenda.reservar({ ...base, fecha: "2027-03-01", hora: "10:00" }), /30 días/);
});

test("máximo 3 citas pendientes por número", () => {
  const tel = "3009998877";
  agenda.reservar({ ...base, telefono: tel, hora: "09:00" });
  agenda.reservar({ ...base, telefono: tel, hora: "10:00" });
  agenda.reservar({ ...base, telefono: tel, hora: "11:00" });
  assert.throws(() => agenda.reservar({ ...base, telefono: tel, hora: "12:00" }), /3 citas pendientes/);
});

test("solo el dueño del número cancela", () => {
  const c = agenda.reservar({ ...base, telefono: "3011112222", hora: "16:00" });
  assert.throws(() => agenda.cancelar(c.codigo, "3019999999"), /No encontré/);
  assert.equal(agenda.cancelar(c.codigo, "3011112222").estado, "cancelada");
  assert.throws(() => agenda.cancelar(c.codigo, "3011112222"), /ya estaba cancelada/);
  // el horario queda libre otra vez
  assert.ok(agenda.horasLibres("2026-12-08", "corte", c.barbero_id).barberos[0].horas.includes("16:00"));
});

test("web: ver_mis_citas no expone citas ajenas por teléfono", async () => {
  const ajena = agenda.reservar({ ...base, telefono: "3023334444", hora: "17:00" });
  const { ejecutar } = crearEjecutor({ canal: "web", codigos: new Set() });
  const r = await ejecutar("ver_mis_citas", { telefono: "3023334444" }); // sin código: nada
  assert.equal(r.citas.length, 0);
  const conCodigo = await ejecutar("ver_mis_citas", { codigo: ajena.codigo, telefono: "3023334444" });
  assert.equal(conCodigo.citas.length, 1);
});

test("whatsapp: usa el número verificado e ignora el que diga el modelo", async () => {
  const { ejecutar } = crearEjecutor({ canal: "whatsapp", telefono: "573045556666", codigos: new Set() });
  const r = await ejecutar("agendar_cita", { fecha: "2026-12-09", hora: "10:00", servicio_id: "barba", nombre: "Leo", telefono: "3000000001" });
  assert.equal(r.ok, true);
  assert.equal(agenda.citaPorCodigo(r.cita.codigo).telefono, "573045556666");
});

test("errores de la agenda vuelven a la IA como texto, no como excepción", async () => {
  const { ejecutar } = crearEjecutor({ canal: "web", codigos: new Set() });
  const r = await ejecutar("ver_disponibilidad", { fecha: "mañana", servicio_id: "corte" });
  assert.match(r.error, /Fecha inválida/);
});

test("la IA recibe horas en formato colombiano y puede agendar con ellas", async () => {
  const { ejecutar } = crearEjecutor({ canal: "whatsapp", telefono: "573004440001", codigos: new Set() });
  const disp = await ejecutar("ver_disponibilidad", { fecha: "2026-12-10", servicio_id: "barba", barbero_id: "julian" });
  const hora = disp.por_barbero[0].horas_libres.find((h) => h.includes("p. m."));
  assert.match(hora, /^\d{1,2}(:\d{2})? p\. m\.$/);
  const r = await ejecutar("agendar_cita", { fecha: "2026-12-10", hora, servicio_id: "barba", barbero_id: "julian", nombre: "Ana" });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.cita.cuando.endsWith(hora), true);
});
