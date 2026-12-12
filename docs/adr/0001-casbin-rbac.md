# ADR 0001：管理后台使用 Casbin RBAC

- 状态：已采纳
- 日期：2026-11-10
- 背景：管理后台原本只有一个共享密码，拿到密码即超管。需要超级管理员 / 运营 / 客服分权，角色变更要能即时失效会话。

## 决策

使用 Casbin（node-casbin）做 RBAC，策略写在 server/pay/permissions.ts，角色持有在 admin_users，会话携带 session_version。

## 备选方案

| 方案 | 结论 |
|---|---|
| 自研 role -> permission 矩阵 | 可行，但策略扩展、审计、测试都要自己写；先不选 |
| OPA / Oso | 需要额外服务或运行时，部署复杂，对当前规模过重 |
| AccessControl（npm） | 功能较窄，主要是角色继承，缺少策略模型 |
| Casbin | 纯 JS、可嵌入、策略与执行分离、Apache-2.0、社区活跃，选中 |

## 可信度依据

- GitHub casbin/casbin：约 20,489 stars（2026-11-10 查询）；
- 许可证 Apache-2.0，允许商用；
- 最近提交 2026-11-04，未归档，Issue 约 39；
- 官方文档完整，Node 适配器成熟；
- 依赖体积可控，无需额外服务。

## 后果

- server/pay 增加 casbin 依赖；根仓库也加 devDependency 供 typecheck 解析；
- 策略随代码评审，不允许网页直接改策略，避免提权；
- 角色变更/禁用/改密通过 session_version 即时撤销；
- 后续若策略复杂到需要动态管理，再评估 Casbin 的 adapter 或独立策略服务。

## 参考

- https://github.com/casbin/casbin
- server/pay/permissions.ts
- docs/cloud-api-unified.md
