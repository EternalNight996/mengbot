> 说明：本文中 `<origin-ip>` 为地址占位符，实际地址见私有运维手册。

# 官网 app.mengbot.com.cn 到底是什么（大白话版）

## 一句话

**线上那个官网，和仓库里 `apps/www` 那个文件夹，是两个不同的东西。**
线上跑的是一个"程序"，仓库里放的是一堆"死文件"，而且服务器压根没在用那堆文件。

## 打个比方

| | 是什么 | 在哪 |
|---|---|---|
| 线上官网 | 一台**会现场排版的机器**：谁来看，页面就按谁的情况生成；还能判断你是不是管理员 | 服务器 `<origin-ip>:3000`，**代码不在本仓库** |
| 仓库里的 `apps/www` | 一本**印好的宣传册**：8 个网页 + 图片 + 样式，拷过去就能看，不需要任何程序 | 本仓库，做好了但**没启用** |

## 三条证据（都是能复跑的）

1. **`apps/www` 没有 `package.json`**
   等于没有"运行说明书"：不用装依赖、不用编译、没有启动命令。它就是一堆文件。

2. **服务器配置把官网的所有访问都转给了那台机器**
   `deploy/edge/Caddyfile:279-284`：`handle { reverse_proxy <origin-ip> }` ——
   连根路径 `*` 都转过去。注释还写着"不能 `file_server`（动态路由会废）"。

3. **静态文件准备好了，但配置里一次都没用**
   `deploy/edge/compose.yaml:22` 把 `/opt/mengbot/www` 挂到 `/srv/www`（只读），
   可是 `Caddyfile` 里 **`/srv/www` 出现 0 次**。
   也就是说：柜子装好了、东西放进去了，**但没人打开它**。

## 所以现状是哪一种

不是"代码迁走了"，也不是"这版切成静态"，而是第三种：

> **静态站做好了、挂载好了，但没上线；线上一直是另一个仓库的 Next 程序。**

`Caddyfile:248` 那句注释"www 的块留作切换用"，说的就是这个备胎状态。

## 这件事影响谁

| 谁 | 影响 |
|---|---|
| **Web owner** | 官网**不归他管**——他改了 `apps/www` 也不会影响线上。他只管 `apps/market`、`apps/docs`、`apps/prompt-mall` 和 pay 里的 19 个页面 |
| **线上功能** | 有一个 `/admin-gateway`（管理端身份校验）只有那台机器能做，静态站做不了。仓库里搜不到它的代码 |
| **统一构建 `build:web`** | 官网跳过。可以先把 market/docs/prompt 三站收成一条命令 |

## 你只需要回答一个问题

> **官网以后要不要改成"纯静态网页"？**

| 选项 | 好处 | 代价 |
|---|---|---|
| **不改（推荐）** | 什么都不用动，官网继续由那台机器负责 | 无 |
| 改成静态 | 省一台服务器、页面更快 | **丢掉现场排版和 `/admin-gateway` 身份校验**；还要在 Caddyfile 里加一段让它真的去发 `/srv/www` 的文件 |
| 先不动，以后再说 | 现状保持，静态站继续当备胎 | 无 |

**我建议"不改"**：那个 `/admin-gateway` 静态站做不了，切过去等于砍功能，而收益只是省一台机器。

## 如果将来真要切，动手清单（先记着，不用现在做）

1. `deploy/edge/Caddyfile`：把 `app.mengbot.com.cn { import site_host }` 换成
   `root * /srv/www` + `file_server` + 保留 `/api/*` 的反代；
2. 删掉那句"不能 file_server"的注释（它就不再成立了）；
3. `refactor/hosts.yaml` 里该 host 的 `unit` 从 `sites/www`（Next）改成静态说明；
4. `apps/www/scripts/build.mjs` 已经在跑（生成 plans.json → 复制到 dist → 校验资源），
   还要补一条"发布到 `/opt/mengbot/www`"的脚本（现有 `release-www.sh` / `publish-www.sh` 可复用）；
5. 上线前用 `node refactor/contract-offline.mjs` 验一遍路由没被改坏。
