-- apikey 账号与余额（国内版）：点数 1 点 = ¥0.01，内部按「微点」整数存
-- 只法币充值；链上通道留给境外主体（见 README）

create table if not exists users (
  id            text primary key,
  oidc_sub      text unique,
  email         text,
  phone         text,
  kyc_level     smallint not null default 0,          -- 0 未实名 / 1 大额已实名
  status        text not null default 'active',        -- active | frozen
  created_at    timestamptz not null default now()
);

create table if not exists accounts (
  user_id        text primary key references users(id),
  balance_micro  bigint not null default 0 check (balance_micro >= 0),  -- 1 点 = 10000 微点
  updated_at     timestamptz not null default now()
);

create table if not exists ledger (
  id          bigserial primary key,
  user_id     text not null references users(id),
  delta_micro bigint not null,                          -- 正=入 负=出
  kind        text not null check (kind in ('topup','spend','refund','grant')),
  ref         text not null,                            -- 订单号 / 结算批次 / 退款单号
  idem_key    text unique,                              -- 幂等键，防重复入账
  at          timestamptz not null default now()
);
create index if not exists ledger_user_at on ledger(user_id, at desc);

create table if not exists api_keys (
  id                 bigserial primary key,
  user_id            text not null references users(id),
  gl_key_id          bigint,                            -- gpt-load AccessKey id
  masked             text not null,
  status             text not null default 'active',
  last_cost_nano_usd bigint not null default 0,         -- 上次结算时网关累计成本（纳美元）
  created_at         timestamptz not null default now()
);

create table if not exists topups (
  id          bigserial primary key,
  user_id     text not null references users(id),
  order_id    text unique not null,
  points      bigint not null,
  amount_fen  bigint not null,
  channel     text not null default 'wechat',
  status      text not null default 'pending',           -- pending | paid | refunded | closed
  paid_at     timestamptz,
  created_at  timestamptz not null default now()
);

create table if not exists settlements (
  id              bigserial primary key,
  user_id         text not null references users(id),
  api_key_id      bigint not null,
  window_from     timestamptz not null,
  window_to       timestamptz not null,
  cost_nano_usd   bigint not null,
  points_micro    bigint not null,
  created_at      timestamptz not null default now(),
  unique (api_key_id, window_to)
);
