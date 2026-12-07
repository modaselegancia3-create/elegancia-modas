-- Frete pelo CEP (Melhor Envio) — já aplicado no Supabase
alter table public.configuracoes
  add column if not exists frete_modo text not null default 'fixo',
  add column if not exists frete_servicos text not null default '1,2',
  add column if not exists pacote_altura int not null default 5,
  add column if not exists pacote_largura int not null default 25,
  add column if not exists pacote_comprimento int not null default 30,
  add column if not exists frete_dias_extra int not null default 1,
  add column if not exists mp_public_key text;
