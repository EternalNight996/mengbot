# 这一块已迁出

`gpt-load`（品牌代理 + 登录层）、`account`（梦币账本）、`admin`（独立发卡后台）三块的维护位已经搬到独立项目：

```
F:\MyApp\eternal\mengbot-apikey
```

转移后的形态：一个进程同时管会话/角色、梦币账本、gpt-load 控制台品牌化与 `/v1/*` 透传；登录统一到 MengBot OIDC，本地口令降为应急；权限拆成 `user` / `admin` / `owner` 三级。

- 为什么搬：这三块与客户端版本号无关，混在主仓里每次发版都要一起走一遍门禁；而且旧实现是两套登录、两套角色，改一处要动三个进程。
- 本目录保留为历史参考，**新改动请去 `mengbot-apikey`**；等新部署跑稳一轮结算后再删除。
- 设计取舍、切换步骤、回滚口径见 `mengbot-apikey/ARCHITECTURE.md` 第 6 节。
