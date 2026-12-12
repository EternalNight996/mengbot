# relay —— 三端 AI 团队的强制沟通中转站

> 规则：**所有跨端沟通必须走这里**。它能被主管（你）实时查看、能 grep、能备份。
> 技术上无法禁止 AI 私自沟通，但**绕过必然被审计发现**。

## 启动

```bash
node relay/server.mjs            # 默认 http://127.0.0.1:4319
RELAY_PORT=4400 node relay/server.mjs
```

浏览器打开 <http://127.0.0.1:4319/> 就能看：看板 / 审计 / 最近 50 条。

## 接口

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/messages` | `{from,to,kind,task,body}`，返回落盘的那条 |
| GET | `/messages?since=<id>&to=<name>` | 增量拉取 |
| GET | `/board` | 任务看板（task / handoff / ack / done 汇总） |
| GET | `/audit` | git 改动 vs 沟通记录 |
| GET | `/health` | 存活 + 消息数 |
| GET | `/` | 网页 |

## 三种消息类型（其余自由）

| kind | 含义 | 必填 |
|---|---|---|
| `task` | 开新活，必须带验收标准 | `task`(id) + `body` |
| `handoff` | 交给别人 | `task` + `to` + `body` |
| `ack` | 接手确认（**缺它不算交接**） | `task` + `from` |
| `done` | 完成 | `task` |

## 每日审计（主管）

```bash
node relay/audit.mjs              # 控制台
node relay/audit.mjs --json       # 机读
node relay/audit.mjs --write      # 落 relay/reports/audit-YYYY-MM-DD.json
```

它把「`git status` 里改了哪些目录」与「今天沟通里提到的目录」对起来，列出**改了却没说过**的目录。

## 数据

- 消息：`relay/data/messages.jsonl`（一行一条，纯文本）
- 日报：`relay/reports/`
- 备份：直接拷目录即可

## 例子

```bash
# 服务端 owner 开活
curl -s -X POST http://127.0.0.1:4319/messages -H "content-type: application/json" \
  -d '{"from":"server","to":"*","kind":"task","task":"T7","body":"把 server/ 顶层剩 495 个文件按域收进子目录；验收：tsc 0 error + verify-all 7 门"}'

# Web owner 交接
curl -s -X POST http://127.0.0.1:4319/messages -H "content-type: application/json" \
  -d '{"from":"web","to":"server","kind":"handoff","task":"T3","body":"pay 静态托管根从 server/pay 改到 web/pay-ui，请你改 server.ts 的 static root"}'

# 对方确认
curl -s -X POST http://127.0.0.1:4319/messages -H "content-type: application/json" \
  -d '{"from":"server","to":"web","kind":"ack","task":"T3","body":"收到，今天下午改完"}'
```
