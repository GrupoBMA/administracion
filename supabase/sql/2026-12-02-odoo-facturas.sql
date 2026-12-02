-- Facturas de cliente de Odoo en la copia (2-dic-2026, pedido del usuario: revisar si hay facturas a nombre de un cliente).
-- La función bma-odoo las lee (account.move de tipo out_invoice y out_refund, con sus renglones de producto)
-- y las guarda con public.bma_odoo_facturas_guardar (solo service_role). Solo se lee de Odoo.

create table if not exists bma.odoo_facturas (
  id int primary key,               -- id de account.move en Odoo
  numero text,                      -- "INV/2026/00012" (o "/" si es borrador)
  tipo text,                        -- out_invoice = factura, out_refund = nota de crédito
  estado text,                      -- draft, posted, cancel
  estado_pago text,                 -- not_paid, in_payment, paid, partial, reversed…
  cliente_id int,
  cliente text,
  rfc text,
  fecha date,
  vence date,
  subtotal numeric,
  total numeric,
  saldo numeric,                    -- lo que falta por pagar
  moneda text,
  compania text,
  vendedor text,
  origen text,                      -- orden de venta (S00101…)
  referencia text,
  uuid text,                        -- folio fiscal, si Odoo lo tiene
  creado timestamptz,
  modificado timestamptz,
  copiado timestamptz not null default now()
);
create index if not exists odoo_facturas_cliente on bma.odoo_facturas (lower(cliente));
create index if not exists odoo_facturas_origen on bma.odoo_facturas (origen);

create table if not exists bma.odoo_factura_lineas (
  id int primary key,               -- id de account.move.line
  factura_id int not null references bma.odoo_facturas (id) on delete cascade,
  producto_id int,
  descripcion text,
  cantidad numeric,
  precio numeric,
  subtotal numeric
);
create index if not exists odoo_factura_lineas_factura on bma.odoo_factura_lineas (factura_id);

alter table bma.odoo_facturas enable row level security;
alter table bma.odoo_factura_lineas enable row level security;
revoke all on bma.odoo_facturas, bma.odoo_factura_lineas from anon, authenticated;

alter table bma.odoo_copias add column if not exists facturas int;

-- Desde cuándo pedir facturas: la última modificada (con 2 días de margen la pone la función); nulo = todas
create or replace function public.bma_odoo_facturas_desde()
returns timestamptz language sql stable security definer set search_path = '' as $$
  select max(modificado) from bma.odoo_facturas
$$;

create or replace function public.bma_odoo_facturas_guardar(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare n int; nl int;
begin
  if p->'facturas' is null or jsonb_typeof(p->'facturas') <> 'array' then
    raise exception 'Faltan las facturas';
  end if;

  insert into bma.odoo_facturas (id, numero, tipo, estado, estado_pago, cliente_id, cliente, rfc, fecha, vence,
      subtotal, total, saldo, moneda, compania, vendedor, origen, referencia, uuid, creado, modificado, copiado)
    select (f->>'id')::int, f->>'numero', f->>'tipo', f->>'estado', f->>'estado_pago', (f->>'cliente_id')::int, f->>'cliente',
      f->>'rfc', (f->>'fecha')::date, (f->>'vence')::date, (f->>'subtotal')::numeric, (f->>'total')::numeric,
      (f->>'saldo')::numeric, f->>'moneda', f->>'compania', f->>'vendedor', f->>'origen', f->>'referencia', f->>'uuid',
      (f->>'creado')::timestamptz, (f->>'modificado')::timestamptz, now()
    from jsonb_array_elements(p->'facturas') f
  on conflict (id) do update set numero = excluded.numero, tipo = excluded.tipo, estado = excluded.estado,
    estado_pago = excluded.estado_pago, cliente_id = excluded.cliente_id, cliente = excluded.cliente, rfc = excluded.rfc,
    fecha = excluded.fecha, vence = excluded.vence, subtotal = excluded.subtotal, total = excluded.total,
    saldo = excluded.saldo, moneda = excluded.moneda, compania = excluded.compania, vendedor = excluded.vendedor,
    origen = excluded.origen, referencia = excluded.referencia, uuid = excluded.uuid, creado = excluded.creado,
    modificado = excluded.modificado, copiado = now();
  get diagnostics n = row_count;

  -- Los renglones de las facturas que llegaron se reemplazan completos
  delete from bma.odoo_factura_lineas
   where factura_id in (select (f->>'id')::int from jsonb_array_elements(p->'facturas') f);
  insert into bma.odoo_factura_lineas (id, factura_id, producto_id, descripcion, cantidad, precio, subtotal)
    select (l->>'id')::int, (l->>'factura_id')::int, (l->>'producto_id')::int, l->>'descripcion',
      (l->>'cantidad')::numeric, (l->>'precio')::numeric, (l->>'subtotal')::numeric
    from jsonb_array_elements(coalesce(p->'lineas', '[]')) l
  on conflict (id) do nothing;
  get diagnostics nl = row_count;

  if p ? 'inicio' then
    update bma.odoo_copias set facturas = n where inicio = (p->>'inicio')::timestamptz;
  end if;
  return jsonb_build_object('facturas', n, 'lineas', nl);
end $$;

revoke all on function public.bma_odoo_facturas_desde() from public, anon, authenticated;
revoke all on function public.bma_odoo_facturas_guardar(jsonb) from public, anon, authenticated;
grant execute on function public.bma_odoo_facturas_desde() to service_role;
grant execute on function public.bma_odoo_facturas_guardar(jsonb) to service_role;
