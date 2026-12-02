// Función de Supabase "bma-odoo": copia de Odoo a Supabase las existencias, los movimientos de inventario
// y (desde el 2-dic-2026) las facturas de cliente con sus renglones (supabase/sql/2026-12-02-odoo-facturas.sql)
// y las órdenes de venta con sus renglones (supabase/sql/2026-12-02-odoo-ordenes.sql).
// Copia del código desplegado (verify_jwt = false: revisa ella misma quién la llama).
// - La llama el admin con "Actualizar" (su sesión de la app; se revisa con bma_sesion()) o la copia automática de cada
//   noche (pg_cron manda la clave del Vault en el encabezado x-bma-cron; se revisa con bma_odoo_cron_valido()).
// - SOLO LEE de Odoo: el ayudante `leer` solo permite search_read; nunca crea, cambia ni borra nada allá.
// - Usuario y clave de Odoo viven en los secretos de Supabase (ODOO_URL, ODOO_USUARIO, ODOO_CLAVE; ODOO_DB opcional).
// - Guarda con public.bma_odoo_guardar (solo service_role), que se queda solo con los cambios.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-bma-cron",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const responder = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// "YYYY-MM-DD HH:MM:SS" de Odoo (UTC) -> ISO
const iso = (s: string | false) => (s ? s.replace(" ", "T") + "Z" : null);
const nombre = (m2o: unknown) => (Array.isArray(m2o) ? String(m2o[1]) : null);
const ident = (m2o: unknown) => (Array.isArray(m2o) ? Number(m2o[0]) : null);

function odoo() {
  const url = (Deno.env.get("ODOO_URL") || "").replace(/\/+$/, "");
  const usuario = Deno.env.get("ODOO_USUARIO") || "";
  const clave = Deno.env.get("ODOO_CLAVE") || "";
  if (!url || !usuario || !clave) throw new Error("Faltan secretos en Supabase: ODOO_URL, ODOO_USUARIO u ODOO_CLAVE");
  const db = Deno.env.get("ODOO_DB") || new URL(url).hostname.split(".")[0];
  let uid: number | null = null;

  async function llamar(service: string, method: string, args: unknown[]) {
    const r = await fetch(url + "/jsonrpc", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", method: "call", params: { service, method, args }, id: Date.now() }),
    });
    if (!r.ok) throw new Error("Odoo respondió " + r.status);
    const j = await r.json();
    if (j.error) throw new Error("Odoo: " + ((j.error.data && j.error.data.message) || j.error.message));
    return j.result;
  }
  async function leer(modelo: string, dominio: unknown[], campos: string[], extra: Record<string, unknown> = {}) {
    if (uid === null) {
      uid = await llamar("common", "authenticate", [db, usuario, clave, {}]);
      if (!uid) throw new Error("Odoo no aceptó el usuario o la clave");
    }
    // Solo search_read, por páginas de 2000
    const todo: any[] = [];
    for (let offset = 0; ; offset += 2000) {
      const pag = await llamar("object", "execute_kw", [db, uid, clave, modelo, "search_read", [dominio],
        { fields: campos, limit: 2000, offset, order: "id", context: { active_test: false }, ...extra }]);
      todo.push(...pag);
      if (pag.length < 2000) return todo;
    }
  }
  return { leer };
}

// Facturas y notas de crédito de cliente (account.move), con sus renglones de producto.
// La primera vez todas; después, las modificadas desde la última copiada (2 días de margen).
async function copiarFacturas(o: { leer: Function }, admin: any, inicio: string) {
  const desde = await admin.rpc("bma_odoo_facturas_desde");
  const dominio: unknown[] = [["move_type", "in", ["out_invoice", "out_refund"]]];
  if (desde.data) {
    dominio.push(["write_date", ">=", new Date(Date.parse(desde.data) - 2 * 864e5).toISOString().slice(0, 19).replace("T", " ")]);
  }
  const base = ["name", "move_type", "state", "payment_state", "partner_id", "invoice_date", "invoice_date_due",
    "amount_untaxed", "amount_total", "amount_residual", "currency_id", "company_id", "invoice_user_id",
    "invoice_origin", "ref", "create_date", "write_date"];
  let fs: any[];
  try { fs = await o.leer("account.move", dominio, [...base, "l10n_mx_edi_cfdi_uuid"]); }
  catch { fs = await o.leer("account.move", dominio, base); }

  // RFC de cada cliente
  const idsCli = [...new Set(fs.map((f: any) => ident(f.partner_id)).filter((x: any) => x))];
  const rfc = new Map<number, string>();
  for (let i = 0; i < idsCli.length; i += 1000) {
    const ps = await o.leer("res.partner", [["id", "in", idsCli.slice(i, i + 1000)]], ["vat"]);
    for (const p of ps) if (p.vat) rfc.set(p.id, p.vat);
  }

  // Renglones de producto
  const ids = fs.map((f: any) => f.id);
  const lineas: any[] = [];
  for (let i = 0; i < ids.length; i += 1000) {
    const parte = ids.slice(i, i + 1000);
    const campos = ["move_id", "product_id", "name", "quantity", "price_unit", "price_subtotal"];
    let ls;
    try { ls = await o.leer("account.move.line", [["move_id", "in", parte], ["display_type", "=", "product"]], campos); }
    catch { ls = await o.leer("account.move.line", [["move_id", "in", parte], ["exclude_from_invoice_tab", "=", false]], campos); }
    for (const l of ls) lineas.push({ id: l.id, factura_id: ident(l.move_id), producto_id: ident(l.product_id),
      descripcion: l.name || null, cantidad: l.quantity, precio: l.price_unit, subtotal: l.price_subtotal });
  }

  const facturas = fs.map((f: any) => ({
    id: f.id, numero: f.name || null, tipo: f.move_type, estado: f.state, estado_pago: f.payment_state || null,
    cliente_id: ident(f.partner_id), cliente: nombre(f.partner_id), rfc: rfc.get(ident(f.partner_id) as number) || null,
    fecha: f.invoice_date || null, vence: f.invoice_date_due || null, subtotal: f.amount_untaxed, total: f.amount_total,
    saldo: f.amount_residual, moneda: nombre(f.currency_id), compania: nombre(f.company_id), vendedor: nombre(f.invoice_user_id),
    origen: f.invoice_origin || null, referencia: f.ref || null, uuid: f.l10n_mx_edi_cfdi_uuid || null,
    creado: iso(f.create_date), modificado: iso(f.write_date),
  }));
  const g = await admin.rpc("bma_odoo_facturas_guardar", { p: { inicio, facturas, lineas } });
  if (g.error) throw new Error("No se pudieron guardar las facturas: " + g.error.message);
  return g.data;
}

// Órdenes de venta (sale.order) con sus renglones de producto (2-dic-2026, supabase/sql/2026-12-02-odoo-ordenes.sql).
// Incluye las que todavía no tienen factura ni entrega. La primera vez todas; después, las modificadas (2 días de margen).
async function copiarOrdenes(o: { leer: Function }, admin: any, inicio: string, codigoAlm: Map<number, string>) {
  const desde = await admin.rpc("bma_odoo_ordenes_desde");
  const dominio: unknown[] = [];
  if (desde.data) {
    dominio.push(["write_date", ">=", new Date(Date.parse(desde.data) - 2 * 864e5).toISOString().slice(0, 19).replace("T", " ")]);
  }
  const base = ["name", "state", "date_order", "partner_id", "user_id", "team_id", "warehouse_id", "company_id",
    "amount_untaxed", "amount_total", "invoice_status", "client_order_ref", "create_date", "write_date"];
  let os: any[];
  try { os = await o.leer("sale.order", dominio, [...base, "delivery_status"]); }
  catch { os = await o.leer("sale.order", dominio, base); }

  const ids = os.map((x: any) => x.id);
  const lineas: any[] = [];
  for (let i = 0; i < ids.length; i += 1000) {
    const ls = await o.leer("sale.order.line", [["order_id", "in", ids.slice(i, i + 1000)], ["display_type", "=", false]],
      ["order_id", "product_id", "name", "product_uom_qty", "qty_delivered", "qty_invoiced", "price_unit", "price_subtotal"]);
    for (const l of ls) lineas.push({ id: l.id, orden_id: ident(l.order_id), producto_id: ident(l.product_id),
      descripcion: l.name || null, cantidad: l.product_uom_qty, entregado: l.qty_delivered, facturado: l.qty_invoiced,
      precio: l.price_unit, subtotal: l.price_subtotal });
  }

  // Productos de las órdenes (solo se agregan los que la copia todavía no tiene)
  const idsProd = [...new Set(lineas.map((l) => l.producto_id).filter((x) => x))];
  const productos: any[] = [];
  for (let i = 0; i < idsProd.length; i += 1000) {
    const ps = await o.leer("product.product", [["id", "in", idsProd.slice(i, i + 1000)]],
      ["display_name", "default_code", "categ_id", "uom_id", "tracking"]);
    for (const p of ps) productos.push({ id: p.id, nombre: p.display_name, codigo: p.default_code || null,
      categoria: nombre(p.categ_id), unidad: nombre(p.uom_id), seguimiento: p.tracking });
  }

  const ordenes = os.map((x: any) => ({
    id: x.id, numero: x.name || null, estado: x.state, fecha: iso(x.date_order),
    cliente_id: ident(x.partner_id), cliente: nombre(x.partner_id), vendedor: nombre(x.user_id), equipo: nombre(x.team_id),
    almacen: x.warehouse_id ? codigoAlm.get(x.warehouse_id[0]) || nombre(x.warehouse_id) : null, compania: nombre(x.company_id),
    subtotal: x.amount_untaxed, total: x.amount_total, estado_factura: x.invoice_status || null,
    estado_entrega: x.delivery_status || null, referencia: x.client_order_ref || null,
    creado: iso(x.create_date), modificado: iso(x.write_date),
  }));
  const g = await admin.rpc("bma_odoo_ordenes_guardar", { p: { inicio, ordenes, lineas, productos } });
  if (g.error) throw new Error("No se pudieron guardar las órdenes: " + g.error.message);
  return g.data;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    let quien = "Copia automática";
    const cron = req.headers.get("x-bma-cron");
    if (cron) {
      const ok = await admin.rpc("bma_odoo_cron_valido", { p: cron });
      if (ok.error || ok.data !== true) return responder({ error: "Clave de la copia automática no válida" }, 403);
    } else {
      const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
        global: { headers: { Authorization: req.headers.get("Authorization") || "" } },
        auth: { persistSession: false },
      });
      const ses = await sb.rpc("bma_sesion");
      if (!ses.error && ses.data && ses.data.rol === "admin") quien = ses.data.nombre;
      else {
        // También la pestaña Inventario de Logística (30-nov-2026): una cuenta de Logística con ve_existencias
        const lg = await sb.rpc("inv_sesion");
        if (lg.error || !lg.data || lg.data.ve_existencias !== true) return responder({ error: "Solo el admin puede actualizar el inventario de Odoo" }, 403);
        const u = await sb.auth.getUser((req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, ""));
        quien = "Logística (" + ((u.data.user && u.data.user.email) || "").split("@")[0] + ")";
      }
    }

    const inicio = new Date().toISOString();
    const o = odoo();

    // Almacenes y todas las ubicaciones (para saber de qué almacén es cada una y si es interna, cliente, ajuste…)
    const almacenes = await o.leer("stock.warehouse", [], ["name", "code"]);
    const codigoAlm = new Map<number, string>(almacenes.map((a: any) => [a.id, a.code]));
    const ubic = await o.leer("stock.location", [], ["usage", "warehouse_id", "complete_name"]);
    const ub = new Map<number, { uso: string; alm: string | null }>();
    for (const u of ubic) ub.set(u.id, { uso: u.usage, alm: u.warehouse_id ? codigoAlm.get(u.warehouse_id[0]) || null : null });

    // Existencias de hoy (ubicaciones internas de cada almacén)
    const quants = await o.leer("stock.quant", [["location_id.usage", "=", "internal"], ["quantity", "!=", 0]],
      ["location_id", "product_id", "lot_id", "quantity", "in_date"]);
    const existencias = [];
    for (const q of quants) {
      const alm = ub.get(q.location_id[0])?.alm;
      if (!alm) continue;
      existencias.push({ almacen: alm, producto_id: q.product_id[0], lote: nombre(q.lot_id) || "", cantidad: q.quantity, llego: iso(q.in_date) });
    }

    // Movimientos hechos: la primera vez todos; después, los que cambiaron desde la copia anterior (con 2 días de margen)
    const ultima = await admin.rpc("bma_odoo_ultima_copia");
    const dominio: unknown[] = [["state", "=", "done"]];
    if (ultima.data) {
      const desde = new Date(Date.parse(ultima.data) - 2 * 864e5).toISOString().slice(0, 19).replace("T", " ");
      dominio.push(["write_date", ">=", desde]);
    }
    const lineas = await o.leer("stock.move.line", dominio, ["date", "create_date", "write_date", "create_uid", "write_uid",
      "reference", "origin", "product_id", "lot_id", "lot_name", "quantity", "location_id", "location_dest_id", "picking_type_id", "picking_id"]);

    // Cliente y orden de venta de cada documento
    const idsPick = [...new Set(lineas.map((l: any) => ident(l.picking_id)).filter((x: any) => x))];
    const pick = new Map<number, any>();
    for (let i = 0; i < idsPick.length; i += 1000) {
      const parte = idsPick.slice(i, i + 1000);
      let ps;
      try { ps = await o.leer("stock.picking", [["id", "in", parte]], ["partner_id", "sale_id", "origin"]); }
      catch { ps = await o.leer("stock.picking", [["id", "in", parte]], ["partner_id", "origin"]); }
      for (const p of ps) pick.set(p.id, p);
    }

    const movimientos = lineas.map((l: any) => {
      const de = ub.get(l.location_id[0]), a = ub.get(l.location_dest_id[0]);
      const p = pick.get(ident(l.picking_id) as number);
      return {
        id: l.id, fecha: iso(l.date), creado: iso(l.create_date), modificado: iso(l.write_date),
        creo: nombre(l.create_uid), modifico: nombre(l.write_uid), referencia: l.reference || null, origen: l.origin || (p && p.origin) || null,
        tipo: nombre(l.picking_type_id), producto_id: l.product_id[0], lote: nombre(l.lot_id) || l.lot_name || "", cantidad: l.quantity,
        de_almacen: de?.alm || null, a_almacen: a?.alm || null, de_ubicacion: nombre(l.location_id), a_ubicacion: nombre(l.location_dest_id),
        de_uso: de?.uso || null, a_uso: a?.uso || null, cliente: p ? nombre(p.partner_id) : null, venta: p ? nombre(p.sale_id) : null,
      };
    });

    // Productos que aparecen en existencias o movimientos
    const idsProd = [...new Set([...existencias.map((e) => e.producto_id), ...movimientos.map((m: any) => m.producto_id)])];
    const productos = [];
    for (let i = 0; i < idsProd.length; i += 1000) {
      const ps = await o.leer("product.product", [["id", "in", idsProd.slice(i, i + 1000)]],
        ["display_name", "default_code", "categ_id", "uom_id", "tracking"]);
      for (const p of ps) productos.push({ id: p.id, nombre: p.display_name, codigo: p.default_code || null,
        categoria: nombre(p.categ_id), unidad: nombre(p.uom_id), seguimiento: p.tracking });
    }

    const g = await admin.rpc("bma_odoo_guardar", { p: {
      inicio, quien, existencias, movimientos, productos,
      almacenes: almacenes.map((a: any) => ({ codigo: a.code, nombre: a.name })),
    } });
    if (g.error) throw new Error("No se pudo guardar la copia: " + g.error.message);

    // Facturas de cliente (2-dic-2026). Aparte: si fallan (p. ej. el usuario de Odoo no tiene Contabilidad),
    // el inventario ya quedó guardado y solo se avisa del error de facturas.
    let facturas: unknown = null;
    try { facturas = await copiarFacturas(o, admin, inicio); }
    catch (e) { facturas = { error: e instanceof Error ? e.message : String(e) }; }

    // Órdenes de venta (2-dic-2026). También aparte: si el usuario de Odoo no tiene Ventas, solo se avisa.
    let ordenes: unknown = null;
    try { ordenes = await copiarOrdenes(o, admin, inicio, codigoAlm); }
    catch (e) { ordenes = { error: e instanceof Error ? e.message : String(e) }; }

    return responder({ ok: true, ...g.data, facturas, ordenes, quien });
  } catch (e) {
    // 200 con el error para que la app pueda leer el mensaje
    return responder({ error: e instanceof Error ? e.message : String(e) });
  }
});
