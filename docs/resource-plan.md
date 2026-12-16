> 说明：本文中 `<hk-edge-ip>` / `<origin-ip>` 为地址占位符，实际地址见私有运维手册。

# MengBot 资源与成本：分阶段最优解

> 基线：2026-11-13 · 内测阶段 · 备案未下

## 一、现状基线

| 资产 | 位置 | 体积 | 备注 |
| --- | --- | --- | --- |
| 边缘（TLS + 静态 + 反代） | 香港轻量 `<hk-edge-ip>` | — | 2C4G / 70G / **30 Mbps / 2 TB 月流量**，90 元/月 |
| 源站（nginx + Node + Docker） | 百度云 `<origin-ip>` | — | 40G 盘，**已用 84%（剩 6.4G）** |
| 站点 | market / prompt / pay / admin / api / accounts / analytics | — | 均由港机 Caddy 终止 TLS 后回源 |
| 安装包 | 港机 `/opt/mengbot/market/teams-files/releases` | **1.43 GB / 9 文件** | GitHub Releases 为主渠道 |
| 静态资源 | 港机磁盘 + COS 冷备 | 8.7 MB | market-assets 7.95 MB、prompt-mall 0.72 MB |
| COS | `mengbot-market-1465666662`（广州，私有） | 迁移后 ≈1.44 GB | 只做冷备 / 将来 CDN 源站 |

实测：港机开机 5.6 天出网 **8.82 GB**（月化 ≈47 GB），套餐 2 TB → 用掉 2.4%。

## 二、单价对照（决定"谁走哪条路"）

| 通道 | 单价 | 适用 |
| --- | --- | --- |
| 香港轻量套餐内流量 | 90 ÷ 2048 ≈ **0.045 元/GB**（已付，用不用都这价） | 页面、`/files/*`、安装包兜底 |
| GitHub Releases | **0** | 安装包主渠道 |
| Gitee Releases | 0，但单文件 ≤100 MB | 只能分卷，体验差，暂不做 |
| COS 外网下行 | **0.50 元/GB** | ❌ 大文件禁止走这里 |
| COS 存储 | 0.118 元/GB/月 | 冷备、源站 |
| CDN→COS 回源 | 0.15 元/GB | 仅静态小资源 |
| 国内 CDN 下行 | ≈0.20 元/GB（需备案） | 备案后的静态加速 |

## 三、分阶段计划

### 阶段 A：内测现在（备案未下，0–2 个月）

**目标：0 增量成本，先把"能跑、能恢复"立住。**

| 内容 | 走哪 | 月成本 |
| --- | --- | --- |
| 安装包下载 | GitHub Releases 主 → 港机兜底（下载页不暴露港机直链） | 0 |
| `latest.yml` 更新 feed | 港机（客户端自动更新不能断） | 0 |
| 站点页面 / 静态资源 | 港机 Caddy 直出 | 0 |
| 数据备份 | 港机与源站各留 7 份 + COS 冷备 | ≈0.03 元 |
| releases 冷备 | COS，**不开公网入口** | 0.17 元 |
| 合计 | 服务器 90 + COS ≈0.2 | **≈90.2 元/月** |

**要做的事**

1. ✅ 安装包进 COS 冷备（本轮完成）
2. ✅ prompt-mall 每日 03:30 备份（数据 + 配置，7 份）
3. ⬜ CAM 给 `mengbot-uploader` 的 IP 条件加 `<origin-ip>` → 备份自动上 COS
4. ⬜ 百度云磁盘清理（84% → 目标 <70%）：`/opt/meng-you` 4.3G、`/opt/mengbot` 3.6G 里挑过期的 build/pgdata 清
5. ⬜ 财务告警：COS 存储 >5 GB / 日下行 >10 GB 通知；轻量流量 >1.5 TB 通知
6. ⬜ 把港机 `market-*.tgz` 的手动备份纳入 cron（与 data 备份同频）

**升级触发**：港机月流量 > 500 GB，或百度云磁盘 > 90%，或安装包下载 > 100 次/月。

### 阶段 B：备案下来（2–4 个月）

**目标：国内首包提速，成本仍控制在个位数。**

| 内容 | 走哪 | 月成本 |
| --- | --- | --- |
| 静态小资源（图片/封面/demo，8.7 MB） | CDN `static.mengbot.com.cn` 回源 COS | 1–5 元 |
| 站点 HTML/JS | CDN 回源港机（可选） | 同上 |
| 安装包 | **仍走 GitHub / 港机，不接 CDN** | 0 |

**动作**

1. 开通 CDN + 授权私有桶回源（`QcloudCDNServiceRole`）
2. `python tmp/cdn-setup.py --area mainland` 建域名，加 CNAME
3. 页面资源路径切到 `static.mengbot.com.cn`（改 `web/data/projects.js` 与 `index.html` 的 cover 前缀）
4. 缓存策略：html no-cache、js/css 一年、图片 7 天（对象元数据已写好）

**升级触发**：CDN 日下行 > 20 GB，或国内用户下载安装包抱怨慢。

### 阶段 C：公测上量（4–8 个月）

**目标：并发与带宽不成为瓶颈。**

| 变化 | 说明 |
| --- | --- |
| 安装包改走 CDN | 量大了 CDN 阶梯价（0.15–0.2 元/GB）才低于"港机超流量 0.8 元/GB" |
| `/uploads` 迁 COS | 投稿量上来后，源站磁盘不再是瓶颈 |
| 数据库备份上 COS | pg dump 每日一份，异地 |
| 源站可能迁国内 | 备案后，国内机器直连 CDN 回源更快 |

**升级触发**：港机月流量 > 1.5 TB，或同时在线 > 50，或源站 CPU 长期 > 70%。

### 阶段 D：规模化（按需）

- 多地域 CDN + 对象存储图片处理（缩略图/格式转换）
- 静态站整站上 COS（源站只留 API）
- 按地域分流：国内 CDN / 海外 Cloudflare

## 四、三条成本红线

1. **安装包不走 COS 直链**：0.5 元/GB，是套餐内流量的 11 倍。
2. **不为了"用上资源包"而动线上链路**：存储 0.17 元/月已经够便宜，下载才是成本。
3. **备份必须有一份不在同一台机器上**：本地 7 份 + COS 冷备，缺一个都算没备。

## 五、决策速查

| 问题 | 答案 |
| --- | --- |
| 大文件放哪 | 免费渠道（GitHub）> 套餐内流量（港机）> CDN > COS 直链 |
| 小静态放哪 | 内测：港机；备案后：CDN 回源 COS |
| 备份放哪 | 本机 7 份 + COS 冷备 |
| 什么时候上 CDN | 备案下来 + 国内首包慢/流量接近套餐 |
| 什么时候扩容 | 港机 1.5 TB/月、并发 50、磁盘 90% |

## 阶段 A 执行记录（2026-11-13）

| 动作 | 结果 |
| --- | --- |
| 港机 market 页面备份纳入 cron | `40 3 * * * /opt/mengbot/deploy/hk/backup-market.sh`，首次产出 `market-pages-20261113-1120.tgz`（22 MB），保留 7 份；旧的 3 份手动全量备份已清理，`/opt/mengbot/backups` 181 M → 85 M |
| 百度云磁盘清理 | journal 3.9 G → 197 M（释放 3.7 G）、apt cache 198 M → 28 K、docker 悬空镜像回收 953 MB（镜像 104 → 13 个）；**磁盘 84% → 59%（剩 16 G）** |
| 服务复核 | `prompt` / `market` / `latest.yml` / `prompt-mall /api/health` 全部 200 |
| 源站备份上 COS（异地） | **已打通**：`prompt-mall/_backups/data-20261113-1933.tgz`（298 KB）落在对象存储 |

### 排查记录：不是 IP 限制，是自写签名器的 bug

一开始源站 PUT 报 `AccessDenied`，而本机 SDK 能写，我误判为「CAM 策略绑了来源 IP」。复核方式：**用同一份标准库脚本在本机 PUT** → 同样 403。

结论：问题在标准库 TC3 签名实现（把 SHA-256 的值塞进了 `x-cos-content-sha1` 头，COS 校验失败即返回 AccessDenied），与 IP、CAM 策略无关。

修复：源站 `pip install cos-python-sdk-v5`（清华镜像），`/opt/prompt-mall/cos-put.py` 改用官方 SDK；`backup.sh` 每日 03:30 备份后自动推 `prompt-mall/_backups/`。**CAM 无需任何操作。**
