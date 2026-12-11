// =====================================================================
// proveedores/index.mjs — Selector de proveedor de IA.
//
// CONTRATO que cumple todo proveedor:
//   conversar({ system, historial, herramientas, ejecutar }) -> Promise<string>
//
//   historial:    [{ role: "user" | "assistant", content: "texto" }]
//   herramientas: [{ nombre, descripcion, parametros (JSON Schema) }]
//   ejecutar:     async (nombre, args) => objeto con el resultado
//
// El proveedor hace el ciclo: llama al modelo -> si pide herramientas, las
// ejecuta con `ejecutar` y le devuelve los resultados -> repite hasta que
// el modelo responda con texto (máximo MAX_PASOS vueltas).
//
// Para agregar otro modelo: crear proveedores/<nombre>.mjs con
// `conversar`, registrarlo abajo y arrancar con IA=<nombre>.
// =====================================================================
export const MAX_PASOS = 6;

const PROVEEDORES = {
  claude: () => import("./claude.mjs"),
  groq: () => import("./groq.mjs"),
  simulado: () => import("./simulado.mjs"),
};

export async function cargarProveedor(nombre) {
  const cargar = PROVEEDORES[nombre];
  if (!cargar) throw new Error(`Proveedor "${nombre}" no existe. Opciones: ${Object.keys(PROVEEDORES).join(", ")}`);
  return cargar(); // import dinámico: solo se carga el SDK del proveedor usado
}
