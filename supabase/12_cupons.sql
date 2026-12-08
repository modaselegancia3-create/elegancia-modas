-- Cupons de desconto (já aplicado no Supabase pela migração "cupons")
create table if not exists public.cupons (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique check (codigo = upper(codigo) and length(codigo) between 3 and 30),
  tipo text not null check (tipo in ('percentual', 'valor')),
  valor numeric not null check (valor > 0),
  limite_usos int,            -- null = ilimitado
  usos int not null default 0,
  validade date,              -- null = sem prazo
  minimo numeric,             -- compra mínima (opcional)
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);
alter table public.cupons enable row level security;
create policy cupons_admin on public.cupons for all using (public.is_admin()) with check (public.is_admin());
alter table public.pedidos add column if not exists cupom_codigo text;
-- baixar_estoque_pedido também soma +1 em cupons.usos quando o pedido é pago.
