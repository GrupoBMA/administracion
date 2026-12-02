-- Órdenes de venta de Odoo en la copia (2-dic-2026, pedido del usuario: comparar las ventas del Drive de Logística
-- con Odoo; antes solo se veían las que ya tenían factura o entrega). La cuenta de Odoo del usuario ya tiene acceso a Ventas.
-- La función bma-odoo las lee (sale.order con sus renglones de producto) y las guarda con
-- public.bma_odoo_ordenes_guardar (solo service_role). Solo se lee de Odoo.

create table if not exists bma.odoo_ordenes (
  id int primary key,               -- id de sale.order en Odoo
  numero text,                      -- "S00705"
  estado text,                      -- draft (cotización), sent, sale (confirmada), cancel
  fecha timestamptz,                -- fecha de la orden
  cliente_id int,
  cliente text,
  vendedor text,                    -- usuario vendedor ("Suc. Zapopan (Américas)", "Humberto…")
  equipo text,                      -- equipo de ventas
  almacen text,                     -- código del almacén de donde sale (S-ZAP, S-BD1…)
  compania text,
  subtotal numeric,
  total numeric,
  estado_factura text,              -- no, to invoice, invoiced, upselling
  estado_entrega text,              -- pending, started, partial, full (si Odoo lo tiene)
  referencia text,                  -- referencia del cliente
  creado timestamptz,
  modificado timestamptz,
  copiado timestamptz not null default now()
);
create index if not exists odoo_ordenes_numero on bma.odoo_ordenes (numero);
create index if not exists odoo_ordenes_fecha on bma.odoo_ordenes (fecha);

create table if not exists bma.odoo_orden_lineas (
  id int primary key,               -- id de sale.order.line
  orden_id int not null references bma.odoo_ordenes (id) on delete cascade,
  producto_id int,
  descripcion text,
  cantidad numeric,
  entregado numeric,
  facturado numeric,
  precio numeric,
  subtotal numeric
);
create index if not exists odoo_orden_lineas_orden on bma.odoo_orden_lineas (orden_id);

alter table bma.odoo_ordenes enable row level security;
alter table bma.odoo_orden_lineas enable row level security;
revoke all on bma.odoo_ordenes, bma.odoo_orden_lineas from anon, authenticated;

alter table bma.odoo_copias add column if not exists ordenes int;

-- Desde cuándo pedir órdenes: la última modificada (con 2 días de margen la pone la función); nulo = todas
create or replace function public.bma_odoo_ordenes_desde()
returns timestamptz language sql stable security definer set search_path = '' as $$
  select max(modificado) from bma.odoo_ordenes
$$;

create or replace function public.bma_odoo_ordenes_guardar(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare n int; nl int;
begin
  if p->'ordenes' is null or jsonb_typeof(p->'ordenes') <> 'array' then
    raise exception 'Faltan las órdenes';
  end if;

  -- Productos que solo aparecen en órdenes (los demás ya los guarda la copia de inventario)
  insert into bma.odoo_productos (id, nombre, codigo, categoria, unidad, seguimiento)
    select (q->>'id')::int, q->>'nombre', q->>'codigo', q->>'categoria', q->>'unidad', q->>'seguimiento'
    from jsonb_array_elements(coalesce(p->'productos', '[]')) q
  on conflict (id) do nothing;

  insert into bma.odoo_ordenes (id, numero, estado, fecha, cliente_id, cliente, vendedor, equipo, almacen, compania,
      subtotal, total, estado_factura, estado_entrega, referencia, creado, modificado, copiado)
    select (o->>'id')::int, o->>'numero', o->>'estado', (o->>'fecha')::timestamptz, (o->>'cliente_id')::int, o->>'cliente',
      o->>'vendedor', o->>'equipo', o->>'almacen', o->>'compania', (o->>'subtotal')::numeric, (o->>'total')::numeric,
      o->>'estado_factura', o->>'estado_entrega', o->>'referencia', (o->>'creado')::timestamptz,
      (o->>'modificado')::timestamptz, now()
    from jsonb_array_elements(p->'ordenes') o
  on conflict (id) do update set numero = excluded.numero, estado = excluded.estado, fecha = excluded.fecha,
    cliente_id = excluded.cliente_id, cliente = excluded.cliente, vendedor = excluded.vendedor, equipo = excluded.equipo,
    almacen = excluded.almacen, compania = excluded.compania, subtotal = excluded.subtotal, total = excluded.total,
    estado_factura = excluded.estado_factura, estado_entrega = excluded.estado_entrega, referencia = excluded.referencia,
    creado = excluded.creado, modificado = excluded.modificado, copiado = now();
  get diagnostics n = row_count;

  -- Los renglones de las órdenes que llegaron se reemplazan completos
  delete from bma.odoo_orden_lineas
   where orden_id in (select (o->>'id')::int from jsonb_array_elements(p->'ordenes') o);
  insert into bma.odoo_orden_lineas (id, orden_id, producto_id, descripcion, cantidad, entregado, facturado, precio, subtotal)
    select (l->>'id')::int, (l->>'orden_id')::int, (l->>'producto_id')::int, l->>'descripcion',
      (l->>'cantidad')::numeric, (l->>'entregado')::numeric, (l->>'facturado')::numeric,
      (l->>'precio')::numeric, (l->>'subtotal')::numeric
    from jsonb_array_elements(coalesce(p->'lineas', '[]')) l
  on conflict (id) do nothing;
  get diagnostics nl = row_count;

  if p ? 'inicio' then
    update bma.odoo_copias set ordenes = n where inicio = (p->>'inicio')::timestamptz;
  end if;
  return jsonb_build_object('ordenes', n, 'lineas', nl);
end $$;

revoke all on function public.bma_odoo_ordenes_desde() from public, anon, authenticated;
revoke all on function public.bma_odoo_ordenes_guardar(jsonb) from public, anon, authenticated;
grant execute on function public.bma_odoo_ordenes_desde() to service_role;
grant execute on function public.bma_odoo_ordenes_guardar(jsonb) to service_role;
