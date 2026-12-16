> 说明：本文中 `<hk-edge-ip>` / `<origin-ip>` 为地址占位符，实际地址见私有运维手册。

# COS 资源与 CDN 接入（market / prompt）

> 更新：2026-11-13 · 桶 `mengbot-market-1465666662`（ap-guangzhou，私有读）

## 已经就绪的部分（实测）

| 前缀 | 内容 | 数量 / 体积 | 验证 |
| --- | --- | --- | --- |
| `market-assets/` | 资产中枢全量客户端资源（catalog.json、packages、teams、skills） | **426 个 / 7,953,343 B** | 预签名 GET 200，字节一致 |
| `prompt-mall/` | 提示词商城静态站（html/css/js/封面/demo） | **22 个 / 716,847 B** | 预签名 GET 200，字节一致 |

上传脚本：`tmp/cos-upload-web.py`（标准库 TC3，可重复执行：HEAD 比大小跳过）；凭据只落 `tmp/cos-credentials.json`（600，`tmp/` 已 gitignore）。
缓存头已按类型写入对象元数据：`html/json → no-cache`，`css/js/svg/woff → max-age=31536000, immutable`，图片 `604800`。

## 当前阻塞：CDN 未开通

调用 `cdn.tencentcloudapi.com` 的 `DescribeDomains` 返回：

```
HTTP 200  {"Response":{"Error":{"Code":"ResourceNotFound.CdnUserNotExists",
          "Message":"未开通 CDN 服务，请开通后再使用此接口"}}}
```

开通 CDN 需要在控制台点一次协议（API 无法代办），并且**私有桶回源**还需要授权 CDN 服务角色（`QcloudCDNServiceRole`）。

## 你需要在控制台做两件事

1. 开通 CDN：<https://console.cloud.tencent.com/cdn> → 「开通 CDN 服务」（按流量计费，可后买流量包）。
2. 私有桶回源授权：首次添加域名时勾选「私有存储桶访问」，控制台会引导 CAM 授权；或在 CAM 手动给 CDN 服务角色授予 `QcloudCOSReadOnlyAccess`。

## 开通后我这边一条命令建好域名

```bash
python tmp/cdn-setup.py --dry          # 只打印将要创建的配置
python tmp/cdn-setup.py                # 实际创建 static.mengbot.com.cn
```

参数（脚本已内置，可用 --domain/--area 覆盖）：

```
Domain       static.mengbot.com.cn
Area         outside（境外，免备案；要国内节点改 --area mainland，需 ICP）
Origin       mengbot-market-1465666662.cos.ap-guangzhou.myqcloud.com
OriginType   cos        CosPrivateAccess on（私有桶回源）
Cache        html/json no-cache · css/js/svg/woff 31536000 · 图片 604800
```

创建后 CNAME 由你加一条解析：

```
static.mengbot.com.cn  CNAME  <CDN 返回的 Cname，形如 xxx.cdn.dnsv1.com>
```

## 站点怎么切过去（两档）

**A. 保守（推荐先做）**：只把图片/封面/demo 走 CDN，页面与 API 仍走现链路。

- `apps/prompt-mall/web/data/projects.js` 里 `cover` 改成 `https://static.mengbot.com.cn/prompt-mall/assets/covers/xxx.svg`
- `apps/prompt-mall/web/index.html` 的 `<img>` 由相对路径改 CDN 绝对地址（或加一个 `ASSET_BASE` 变量统一拼）

**B. 整站静态走 CDN**：`prompt.mengbot.com.cn` 的 CNAME 直接指向 CDN（回源 COS），`/api`、`/uploads` 用 CDN 的「规则引擎」回源到百度云 `<origin-ip>:80`。

- 收益最大，但要改解析，且 `/uploads`（用户投稿）仍必须在源站，规则要配细
- 回滚成本高，建议等 A 稳定一周再做

## 备选：不开 CDN 也能让资源走 COS

对 `prompt-mall/` 前缀做**对象级 public-read ACL**（不动桶权限），再让香港 Caddy 反代到 COS 域名：

```caddyfile
handle /cos-assets/* {
	rewrite * /prompt-mall{path}
	reverse_proxy mengbot-market-1465666662.cos.ap-guangzhou.myqcloud.com
}
```

代价：对象公开可读（静态资源本来就公开）、多一跳香港→广州。**要改 ACL，需你确认后再动**——默认不做。

## 验收清单（CDN 生效后）

```bash
curl -sI https://static.mengbot.com.cn/prompt-mall/assets/covers/saltline.webp | head -5   # 200 + x-cache
curl -sI https://static.mengbot.com.cn/market-assets/catalog.json | head -5                 # Cache-Control: no-cache
curl -s  https://static.mengbot.com.cn/market-assets/catalog.json | wc -c                  # 6815
```

## 回滚

- 域名：CDN 控制台停用/删除 `static.mengbot.com.cn`，DNS 记录删掉即可；站点没有硬依赖（A 档切换是页面里的绝对地址，改回相对路径一行）。
- COS：`prompt-mall/` 前缀可整体删除，不影响 `market-assets/` 与 `releases/`。

## releases 迁移（2026-11-13 已完成）

| 项 | 结果 |
| --- | --- |
| 上源 | 港机 `/opt/mengbot/market/teams-files/releases`，9 文件 / **1,430,840,283 B** |
| 目标 | `market-assets/releases/latest/`（与站内 `/files/releases/latest/*` 对齐） |
| 方式 | 港机本地直传，`upload_file(PartSize=8, MAXThread=1, 重试 3)`，HEAD 比大小跳过 |
| 耗时 | **2,350 秒（39 分钟）**，实测约 0.6 MB/s |
| 对账 | `EXPECTED 1,430,840,283 = ACTUAL 1,430,840,283`，`MISSING=0 MISMATCH=0` → **PASS** |
| 收尾 | 港机 `/tmp/cos-creds.json`、`/tmp/up_releases.py` 已删除；凭据未落盘 |

**这份 releases 只做冷备，不对外发流量**：客户端仍从 `market.mengbot.com.cn/files/releases/*`（港机磁盘）拉，`latest.yml` 未受影响。要启用公网下载必须先上 CDN + 防盗链，否则按 0.5 元/GB 计费（详见 `docs/resource-plan.md` 的成本红线）。

---

## 原计划记录（保留）


装包体积 1.43 GB（9 个文件，含 AppImage 318 MB ×2、deb 270 MB、Setup.exe 261 MB ×2、blockmap 与 yml），家宽跨境直传必然失败，所以改由**香港边缘机自己传**（30 Mbps 上行，不占本地上行）。

| 项 | 值 |
| --- | --- |
| 源 | `<hk-edge-ip>:/opt/mengbot/market/teams-files/releases` |
| 目标 | `market-assets/releases/<相对路径>`（与站内 `/files/releases/*` 一一对应，便于将来 CDN 规则 `/files/* → /market-assets/*`） |
| 方式 | 港机 `pip install cos-python-sdk-v5`，`upload_file(PartSize=8, MAXThread=1, 重试 3)`，HEAD 比大小跳过已传 |
| 实测速率 | 约 **0.5 MB/s**（跨境家宽同级链路的 5–8 倍），预计 **45–60 分钟** |
| 日志 | 港机 `/tmp/up_releases.log`；进度可用 `list_parts` 看已传分片 |

```bash
# 进度：正在传的对象与已传字节
python -c "from qcloud_cos import *; ..."   # 见 tmp 脚本 list_multipart_uploads/list_parts
# 完成判定：日志出现 DONE ok=.. skip=.. fail=0
tail -3 /tmp/up_releases.log    # 在 <hk-edge-ip> 上
```

完成后要做的两件事：

1. 校验 COS 上 `market-assets/releases/` 的 9 个对象大小与源一致；
2. 删除港机 `/tmp/cos-creds.json` 与 `/tmp/up_releases.py`（凭据不落盘）。

注意：**releases 的迁移不影响线上**——客户端拉的是 `market.mengbot.com.cn/files/releases/*`，仍由港机本地磁盘提供；COS 这份是冷备 / 将来 CDN 的源站。