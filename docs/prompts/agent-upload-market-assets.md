# 任务提示词：登录云资源并上传 MengBot 资源包

> 复制下面整段给另一个 agent。它自包含，不依赖本会话上下文。

---

## 你的任务

把 MengBot 市场的资源上传到腾讯云 COS，可选地把安装包发布到 GitHub / Gitee Release，并验证下载链路可用。

仓库：`F:\MyApp\eternal\mengbot\mengbot`
目标桶：`mengbot-market-1465666662`（地域 `ap-guangzhou`，私有读，单 AZ）

## 凭据（只读取，不回显）

| 用途 | 位置 | 说明 |
|---|---|---|
| COS | `F:\MyApp\eternal\mengbot\mengbot\tmp\cos-credentials.json` | `{secretId, secretKey, bucket, region}`，文件权限 600 |
| Gitee | 环境变量 `GITEE_TOKEN` | 从本机密钥库取：`python ~/.config/memory-eternal/secrets.py --names` 查名字，再 `... --require GITEE_TOKEN --run -- <命令>` |
| GitHub | `gh auth status` 或 `GH_TOKEN` | 无则跳过 GitHub 线路 |

**硬规则**：不把 SecretId/SecretKey/token 打印到终端、日志、聊天或写进代码；脚本从文件或环境变量读取。

## 环境

- Python 3.13，已安装 `cos-python-sdk-v5`
- 不要 `pip install coscmd`（本机不需要，SDK 够用）

## 步骤

### 1. 连通性（30 秒）

```python
import json
from qcloud_cos import CosConfig, CosS3Client
c = json.load(open(r"F:/MyApp/eternal/mengbot/mengbot/tmp/cos-credentials.json", encoding="utf-8"))
client = CosS3Client(CosConfig(Region=c["region"], SecretId=c["secretId"], SecretKey=c["secretKey"], Scheme="https"))
print(client.list_objects(Bucket=c["bucket"], Prefix="market-assets/", MaxKeys=1)["Name"])
```

- 200 → 继续
- 403 `AccessDenied` → 凭据所属子用户没关联 COS 策略；让有权限的人去 CAM → 用户 → 授权 → `QcloudCOSDataFullControl`，然后重试
- 超时 → 检查本机网络，别改桶配置

### 2. 上传客户端资源（幂等，约 1 分钟）

```python
import json, os
from qcloud_cos import CosConfig, CosS3Client
c = json.load(open(r"F:/MyApp/eternal/mengbot/mengbot/tmp/cos-credentials.json", encoding="utf-8"))
client = CosS3Client(CosConfig(Region=c["region"], SecretId=c["secretId"], SecretKey=c["secretKey"], Scheme="https"))
root = r"F:/MyApp/eternal/mengbot/mengbot/apps/market/dist/cn/files"
n = 0
for base, _d, files in os.walk(root):
    for name in files:
        full = os.path.join(base, name)
        key = "market-assets/" + os.path.relpath(full, root).replace(os.sep, "/")
        client.upload_file(Bucket=c["bucket"], LocalFilePath=full, Key=key)
        n += 1
print("uploaded", n)
```

预期：**426 个文件 / 7,958,790 字节**。重复跑安全（同 key 覆盖）。

### 3. 上传安装包（可选，慢，需断点）

先 HEAD 比对大小，一致则跳过；分片要小：

```python
client.upload_file(Bucket=c["bucket"], LocalFilePath=local_exe,
                   Key="releases/latest/MengBot-Setup.exe",
                   EnableMD5=False, PartSize=2, MAXThread=1)
```

- 单文件 > 200 MB 且本机上行 < 2 MB/s 时，夜间跑或分批
- 失败重试上限 3 次，仍失败就报告，不要无限重试

### 4. 验签下载（必须做）

```python
url = client.get_presigned_url(Bucket=c["bucket"], Key="market-assets/catalog.json", Method="GET", Expired=60)
print(url)   # 立刻 curl -o NUL -w "%{http_code} %{size_download}" "<url>"
```

期望 `200 6815`（catalog.json 字节数）。过期后再请求应 403。

### 5. 发布到 Release（可选）

- GitHub：`gh release upload <tag> release/MengBot-0.1.223-setup.exe --clobber`
- Gitee：`POST https://gitee.com/api/v5/repos/{owner}/{repo}/releases` 建 release，再
  `POST /releases/{id}/attach_files` 上传；**Gitee 附件单文件通常限 100 MB**，超限就分卷或只放校验文件
- 下载页只认 `apps/market/data/downloads.json` 的 `releasePage` 与各平台 `file`

## 验收清单

- [ ] `market-assets/` 下 426 个 key，合计 7.96 MB
- [ ] 预签名 URL 返回 200，字节数与本地一致；过期后 403
- [ ] `https://market.mengbot.com.cn/download/` 200，页面只给 GitHub/Gitee 下载，不含 `files/releases` 直链
- [ ] `https://market.mengbot.com.cn/files/releases/latest/latest.yml` 仍 200（客户端自动更新 feed，不能断）

## 禁止

- 删桶、改桶权限为公有读、删除 `releases/latest/`（自动更新依赖它）
- 改域名解析、备案、CDN 配置
- 把密钥写进仓库文件、提交、粘贴到聊天
- 对失败的上传无限重试

## 失败对照表

| 现象 | 原因 | 处理 |
|---|---|---|
| 403 AccessDenied | 子用户无 COS 策略 | CAM 授权后重试 |
| HEAD 卡住、网卡零流量 | 跨境上行被限 | 换本机上传或降分片 |
| `some upload_part fail after max_retry` | 分片大/网络抖 | PartSize=2、MAXThread=1、重试 3 次 |
| 预签名 403 | 链接过期 | 重新生成（Expired=60~300） |
| Gitee 上传 413 | 超过附件上限 | 分卷或只传校验文件 |
