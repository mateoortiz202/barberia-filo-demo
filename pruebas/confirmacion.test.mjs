// Pruebas del "sí" claro y de la propuesta pendiente (sin IA, sin red).
import { test } from "node:test";
import assert from "node:assert/strict";
import { leerSi, leerDatos, extraerNombre, inferirPropuesta, datosConocidos } from "../confirmacion.mjs";

test("sí claros, con y sin nombre", () => {
  for (const t of ["sí", "Si", "dale", "sí dale", "de una", "Listo, gracias", "ok", "sí, agéndamela", "perfecto, hágale", "esa me sirve"]) {
    assert.equal(leerSi(t).si, true, t);
  }
  assert.deepEqual(leerSi("sí dale, me llamo Mateo"), { si: true, nombre: "Mateo", celular: null });
  assert.deepEqual(leerSi("sí, a nombre de Carlos, mi cel es 300 123 4567"), { si: true, nombre: "Carlos", celular: "3001234567" });
  assert.deepEqual(leerSi("sí, agéndamela, soy Mateo"), { si: true, nombre: "Mateo", celular: null });
  assert.equal(leerSi("Sí, Carlos Pérez").nombre, "Carlos Pérez");
});

test("NO son un sí claro (deben ir a la IA)", () => {
  for (const t of [
    "no", "sí pero mejor a las 2", "mejor el viernes", "sí, ¿y cuánto vale la barba?", "hmm no sé",
    "sí, con Andrés mejor", "dale pero cambia el barbero", "a las 3 está bien, con el que sea",
    "cuánto cuesta?", "sí, y también para mi hijo", "",
  ]) {
    assert.equal(leerSi(t).si, false, t);
  }
});

test("nombres: frases típicas y falsos positivos", () => {
  assert.equal(extraerNombre("me llamo juan david y mi cel es 3001234567"), "Juan David");
  assert.equal(extraerNombre("soy nuevo por acá"), null);
  assert.equal(extraerNombre("soy de Laureles"), null);
  assert.equal(leerDatos("Mateo").nombre, "Mateo");
  assert.deepEqual(leerDatos("Ana María, 300 555 0101"), { nombre: "Ana María", celular: "3005550101" });
  assert.equal(leerDatos("no, mejor mañana").nombre, null);
  assert.deepEqual(datosConocidos([{ role: "user", content: "hola, soy Pedro" }, { role: "assistant", content: "soy Nico" }]), { nombre: "Pedro", celular: null });
});

const BARBEROS = [{ id: "andres", nombre: "Andrés" }, { id: "camilo", nombre: "Camilo" }, { id: "julian", nombre: "Julián" }];
const consulta = {
  fecha: "2026-12-08", servicio_id: "fade", barbero_id: "camilo",
  libres: [{ id: "camilo", nombre: "Camilo", horas: ["12:45", "13:00", "13:15"] }],
};

test("propuesta: una sola hora concreta y pregunta de agendar", () => {
  assert.deepEqual(
    inferirPropuesta("Corte fade, 2026‑12‑08 a la 1 p. m., con Camilo, $35.000. ¿Te la agendo?", consulta, BARBEROS),
    { fecha: "2026-12-08", hora: "13:00", servicio_id: "fade", barbero_id: "camilo" });
  assert.equal(inferirPropuesta("Martes 8 de diciembre, 1:15 p. m. con Camilo. ¿Te la agendo?", consulta, BARBEROS).hora, "13:15");
});

test("propuesta: casos dudosos no generan propuesta", () => {
  const no = (t, c = consulta) => assert.equal(inferirPropuesta(t, c, BARBEROS), null, t);
  no("Tengo 1 p. m. y 1:15 p. m. con Camilo. ¿Cuál te agendo?");          // dos horas
  no("Camilo tiene libre la 1 p. m. ¿Quieres otra cosa?");               // no pregunta por agendar
  no("Corte + barba a la 1 p. m. con Camilo. ¿Te la agendo?");          // otro servicio
  no("Fade el 9 de diciembre a la 1 p. m. con Camilo. ¿Te la agendo?"); // otro día
  no("Fade a las 4 p. m. con Camilo. ¿Te la agendo?");                  // hora no libre
  no("Fade a la 1 p. m. con Andrés. ¿Te la agendo?");                   // barbero sin esa hora
  no("Fade a la 1 p. m. con Camilo. ¿Te la agendo?", null);            // sin consulta previa
});

test("propuesta: Nico lista varias horas pero la persona había pedido una", () => {
  const texto = "Mañana con Camilo tengo libre: *1 p. m.*, *1:15 p. m.*, *12:45 p. m.* ¿Te agendo alguna de esas horas?";
  assert.equal(inferirPropuesta(texto, consulta, BARBEROS, "¿tienen turno mañana a la 1 con Camilo para un fade?").hora, "13:00");
  assert.equal(inferirPropuesta(texto, consulta, BARBEROS, "¿qué tienen mañana?"), null);
});

test("propuesta: Nico pide los datos en vez de preguntar", () => {
  const p = inferirPropuesta("Quedaría el fade con Camilo a la 1 p. m. Necesito tu nombre y celular para confirmar la cita.", consulta, BARBEROS);
  assert.deepEqual(p.falta, ["nombre", "celular"]);
  assert.deepEqual(leerDatos("Carlos, 300 123 4567"), { nombre: "Carlos", celular: "3001234567" });
  assert.equal(leerDatos("sí, Mateo").nombre, "Mateo");
  assert.equal(leerDatos("sí").nombre, null);
});
