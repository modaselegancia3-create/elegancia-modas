-- Checkout Mercado Pago (já aplicado no Supabase pelo Claude)
alter table public.pedidos
  add column if not exists entrega text not null default 'envio',
  add column if not exists mp_status text,
  add column if not exists estoque_baixado boolean not null default false,
  add column if not exists pago_em timestamptz;
alter table public.configuracoes
  add column if not exists frete_fixo numeric(10,2) default 0,
  add column if not exists retirada_ativa boolean not null default true,
  add column if not exists retirada_texto text default 'Retirar na loja em Pontalina-GO';

create or replace function public.baixar_estoque_pedido(p_pedido uuid)
returns void language plpgsql security definer set search_path = public as $$
declare it record;
begin
  update public.pedidos set estoque_baixado = true where id = p_pedido and estoque_baixado = false;
  if not found then return; end if;
  for it in select variante_id, quantidade from public.pedido_itens where pedido_id = p_pedido loop
    update public.variantes set estoque = greatest(estoque - it.quantidade, 0) where id = it.variante_id;
  end loop;
end; $$;
revoke all on function public.baixar_estoque_pedido(uuid) from public, anon, authenticated;
grant execute on function public.baixar_estoque_pedido(uuid) to service_role;

drop policy if exists item_admin on public.pedido_itens;
create policy item_admin on public.pedido_itens for all using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.pedidos, public.pedido_itens, public.clientes to service_role;
grant select, update on public.pedidos to authenticated;
grant select on public.pedido_itens to authenticated;
