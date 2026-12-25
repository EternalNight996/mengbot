// Generated from apps/market/data/mcp-install-manifests.json — do not edit by hand.
// Regenerate with scripts/generate-mcp-install-manifests.mjs when the market publishes new manifests.
import type { McpInstallCatalog } from "./mcp-install";

export const MCP_INSTALL_CATALOG: McpInstallCatalog = {
  "format": "mengbot.mcp.installs",
  "version": 1,
  "updatedAt": "2026-12-25",
  "items": {
    "@modelcontextprotocol/fetch": {
      "status": "ready",
      "registryName": "fetch",
      "transport": "stdio",
      "runtime": {
        "kind": "uvx",
        "label": "uv（uvx）",
        "note": "需要本机安装 uv（提供 uvx 命令）；首次运行会从 PyPI 下载并隔离运行该 MCP 包，需要联网。"
      },
      "command": "uvx",
      "args": [
        "mcp-server-fetch"
      ],
      "inputs": [],
      "auth": {
        "kind": "none",
        "note": "抓取网页内容本身不需要 API Key。"
      },
      "provenance": {
        "source": "https://modelscope.cn/mcp/servers/@modelcontextprotocol/fetch",
        "upstream": "https://github.com/modelcontextprotocol/servers/tree/main/src/fetch",
        "checkedAt": "2026-12-25"
      },
      "notes": "采用官方推荐的 uvx 配置；官方还提供 python -m mcp_server_fetch 与 Docker 两种启动方式。"
    },
    "itshen/xsct-bench": {
      "status": "ready",
      "registryName": "xsct-bench",
      "transport": "http",
      "runtime": {
        "kind": "remote",
        "label": "远程 MCP（无需本地运行时）"
      },
      "url": "https://xsct.ai/mcp",
      "inputs": [],
      "auth": {
        "kind": "none",
        "note": "无需凭据即可连接。"
      },
      "provenance": {
        "source": "https://modelscope.cn/mcp/servers/itshen/xsct-bench",
        "upstream": "https://xsct.ai/",
        "checkedAt": "2026-12-25"
      },
      "notes": "官方 README 明确要求使用 xsct.ai 直连地址；ModelScope 的临时托管地址 24 小时过期，不采用。"
    },
    "@amap/amap-maps": {
      "status": "ready",
      "registryName": "amap-maps",
      "transport": "stdio",
      "runtime": {
        "kind": "npx",
        "label": "Node.js + npx",
        "note": "需要本机有 Node.js 18+ 与 npx；首次运行会从 npm 下载该 MCP 包，需要联网。"
      },
      "command": "npx",
      "args": [
        "-y",
        "@amap/amap-maps-mcp-server"
      ],
      "inputs": [
        {
          "key": "AMAP_MAPS_API_KEY",
          "label": "高德地图 API Key",
          "required": true,
          "secret": true,
          "description": "在高德开放平台申请的 Key。"
        }
      ],
      "auth": {
        "kind": "api-key",
        "note": "通过环境变量 AMAP_MAPS_API_KEY 传入高德开放平台 Key。"
      },
      "provenance": {
        "source": "https://modelscope.cn/mcp/servers/@amap/amap-maps",
        "checkedAt": "2026-12-25"
      }
    },
    "slcatwujian/bing-cn-mcp-server": {
      "status": "ready",
      "registryName": "bing-search",
      "transport": "stdio",
      "runtime": {
        "kind": "npx",
        "label": "Node.js + npx",
        "note": "需要本机有 Node.js 18+ 与 npx；首次运行会从 npm 下载该 MCP 包，需要联网。"
      },
      "command": "npx",
      "args": [
        "-y",
        "bing-cn-mcp"
      ],
      "inputs": [],
      "auth": {
        "kind": "none",
        "note": "无需凭据即可启动。"
      },
      "provenance": {
        "source": "https://modelscope.cn/mcp/servers/slcatwujian/bing-cn-mcp-server",
        "checkedAt": "2026-12-25"
      },
      "notes": "取官方 ServerConfig 的第一种标准配置（npx -y bing-cn-mcp）；Windows 的 cmd 包装与占位示例不采用。"
    },
    "ths/thsfazhi-law": {
      "status": "unavailable",
      "reason": "发布页只提供工具说明与 API Key 申请地址，没有公开可核验的 MCP 服务 URL、传输方式或启动配置。",
      "provenance": {
        "source": "https://modelscope.cn/mcp/servers/ths/thsfazhi-law",
        "checkedAt": "2026-12-25"
      }
    },
    "Alipay/alipay-subscription": {
      "status": "ready",
      "registryName": "alipay-subscription",
      "transport": "stdio",
      "runtime": {
        "kind": "npx",
        "label": "Node.js + npx",
        "note": "需要本机有 Node.js 18+ 与 npx；首次运行会从 npm 下载该 MCP 包，需要联网。"
      },
      "command": "npx",
      "args": [
        "-y",
        "@alipay/open-mcp-server"
      ],
      "inputs": [
        {
          "key": "AP_APP_ID",
          "label": "支付宝应用 ID",
          "required": true,
          "description": "开放平台应用的 App ID。"
        },
        {
          "key": "AP_APP_KEY",
          "label": "支付宝应用受限私钥",
          "required": true,
          "secret": true,
          "description": "应用受限私钥，PKCS#8 格式；请妥善保管。"
        }
      ],
      "auth": {
        "kind": "api-key",
        "note": "按官方 EnvSchema 通过 AP_APP_ID、AP_APP_KEY 传入应用凭据。"
      },
      "provenance": {
        "source": "https://modelscope.cn/mcp/servers/Alipay/alipay-subscription",
        "checkedAt": "2026-12-25"
      }
    },
    "ths/ths-kuaicha-search": {
      "status": "unavailable",
      "reason": "发布页说明需要 API Key 与 Authorization: Bearer 头，但没有给出实际服务 URL 与完整连接配置，不能可靠猜测。",
      "provenance": {
        "source": "https://modelscope.cn/mcp/servers/ths/ths-kuaicha-search",
        "checkedAt": "2026-12-25"
      }
    },
    "TianYanCha/tyc-mcp": {
      "status": "ready",
      "registryName": "tyc-mcp",
      "transport": "stdio",
      "runtime": {
        "kind": "npx",
        "label": "Node.js + npx",
        "note": "需要本机有 Node.js 18+ 与 npx；首次运行会从 npm 下载该 MCP 包，需要联网。"
      },
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote",
        "https://mcp.tianyancha.com/v1",
        "--header",
        "Authorization:${YOUR_API_KEY}"
      ],
      "inputs": [
        {
          "key": "YOUR_API_KEY",
          "label": "天眼查 API Key",
          "required": true,
          "secret": true,
          "description": "前往 ai.tianyancha.com 获取 API Key；官方配置通过 mcp-remote 转发并在 Authorization 头中携带。"
        }
      ],
      "auth": {
        "kind": "api-key",
        "note": "官方配置：mcp-remote 以 Authorization: ${YOUR_API_KEY} 请求 https://mcp.tianyancha.com/v1。"
      },
      "provenance": {
        "source": "https://modelscope.cn/mcp/servers/TianYanCha/tyc-mcp",
        "checkedAt": "2026-12-25"
      }
    },
    "@supabase-community/supabase-mcp": {
      "status": "ready",
      "registryName": "supabase",
      "transport": "http",
      "runtime": {
        "kind": "remote",
        "label": "远程 MCP（无需本地运行时）"
      },
      "url": "https://mcp.supabase.com/mcp",
      "inputs": [],
      "auth": {
        "kind": "oauth",
        "note": "远程 Streamable HTTP 服务；首次连接可能要求 Supabase 账号 OAuth 登录授权，若测试返回需要登录，请在插件列表中对该服务完成登录。"
      },
      "provenance": {
        "source": "https://modelscope.cn/mcp/servers/@supabase-community/supabase-mcp",
        "checkedAt": "2026-12-25"
      }
    },
    "yorklu/AI_Go_Hotel_MCP": {
      "status": "ready",
      "registryName": "rollinggo-hotel",
      "transport": "http",
      "runtime": {
        "kind": "remote",
        "label": "远程 MCP（无需本地运行时）"
      },
      "url": "https://mcp.rollinggo.cn/mcp",
      "headers": {
        "Authorization": "Bearer ${ROLLINGGO_API_KEY}"
      },
      "inputs": [
        {
          "key": "ROLLINGGO_API_KEY",
          "label": "RollingGo API Key",
          "required": true,
          "secret": true,
          "description": "在 RollingGo 平台申请的个人 API Key；官方要求请求头 Authorization: Bearer <KEY>。"
        }
      ],
      "auth": {
        "kind": "api-key",
        "note": "远程 Streamable HTTP；请求头 Authorization: Bearer <ROLLINGGO_API_KEY>。"
      },
      "provenance": {
        "source": "https://modelscope.cn/mcp/servers/yorklu/AI_Go_Hotel_MCP",
        "checkedAt": "2026-12-25"
      }
    },
    "zephyr/douyin-mcp-server": {
      "status": "ready",
      "registryName": "douyin-mcp",
      "transport": "stdio",
      "runtime": {
        "kind": "uvx",
        "label": "uv（uvx）",
        "note": "需要本机安装 uv（提供 uvx 命令）；首次运行会从 PyPI 下载并隔离运行该 MCP 包，需要联网。"
      },
      "command": "uvx",
      "args": [
        "douyin-mcp-server"
      ],
      "inputs": [
        {
          "key": "DASHSCOPE_API_KEY",
          "label": "百炼 DashScope API Key",
          "required": true,
          "secret": true,
          "description": "用于抖音文案提取等能力的阿里云百炼 DashScope API Key。"
        }
      ],
      "auth": {
        "kind": "api-key",
        "note": "通过环境变量 DASHSCOPE_API_KEY 传入 DashScope 密钥。"
      },
      "provenance": {
        "source": "https://modelscope.cn/mcp/servers/zephyr/douyin-mcp-server",
        "checkedAt": "2026-12-25"
      }
    },
    "Launini/ChatPPT-MCP": {
      "status": "unavailable",
      "reason": "发布页仅说明推荐 Streamable HTTP 并给出演示视频，未写出可核验的 MCP 服务 URL、请求头或本地启动命令。",
      "provenance": {
        "source": "https://modelscope.cn/mcp/servers/Launini/ChatPPT-MCP",
        "checkedAt": "2026-12-25"
      }
    },
    "MChina/mcd_mcp_server": {
      "status": "unavailable",
      "reason": "发布页只给出平台首页 https://open.mcd.cn/mcp 与“登录后获取 MCP Token”的说明，没有给出传输方式、服务 URL 与鉴权头的机器可读配置。",
      "provenance": {
        "source": "https://modelscope.cn/mcp/servers/MChina/mcd_mcp_server",
        "checkedAt": "2026-12-25"
      }
    },
    "@Joooook/12306-mcp": {
      "status": "ready",
      "registryName": "mcp-12306",
      "transport": "stdio",
      "runtime": {
        "kind": "npx",
        "label": "Node.js + npx",
        "note": "需要本机有 Node.js 18+ 与 npx；首次运行会从 npm 下载该 MCP 包，需要联网。"
      },
      "command": "npx",
      "args": [
        "-y",
        "12306-mcp"
      ],
      "inputs": [],
      "auth": {
        "kind": "none",
        "note": "无需凭据即可启动。"
      },
      "provenance": {
        "source": "https://modelscope.cn/mcp/servers/@Joooook/12306-mcp",
        "checkedAt": "2026-12-25"
      },
      "notes": "官方 mcpServers 键为 12306-mcp，含数字开头不能直接作为 MengBot 本地服务名，映射为 mcp-12306。"
    },
    "@PsychArch/Jina-AI-MCP-Tools": {
      "status": "ready",
      "registryName": "jina-mcp-tools",
      "transport": "stdio",
      "runtime": {
        "kind": "npx",
        "label": "Node.js + npx",
        "note": "需要本机有 Node.js 18+ 与 npx；首次运行会从 npm 下载该 MCP 包，需要联网。"
      },
      "command": "npx",
      "args": [
        "jina-mcp-tools",
        "--transport",
        "stdio",
        "--tokens-per-page",
        "15000",
        "--search-endpoint",
        "standard"
      ],
      "inputs": [
        {
          "key": "JINA_API_KEY",
          "label": "Jina API Key（可选）",
          "required": false,
          "secret": true,
          "description": "官方示例标注为 optional；不填可匿名试用但可能受额度限制。"
        }
      ],
      "auth": {
        "kind": "api-key",
        "note": "JINA_API_KEY 可选；也可在服务/插件设置中补填环境变量。"
      },
      "provenance": {
        "source": "https://modelscope.cn/mcp/servers/@PsychArch/Jina-AI-MCP-Tools",
        "checkedAt": "2026-12-25"
      }
    },
    "@ChromeDevTools/chrome-devtools-mcp": {
      "status": "ready",
      "registryName": "chrome-devtools",
      "transport": "stdio",
      "runtime": {
        "kind": "npx",
        "label": "Node.js + npx",
        "note": "需要本机有 Node.js 18+ 与 npx；首次运行会从 npm 下载该 MCP 包，需要联网。"
      },
      "command": "npx",
      "args": [
        "chrome-devtools-mcp@latest"
      ],
      "inputs": [],
      "auth": {
        "kind": "none",
        "note": "无需凭据即可启动。"
      },
      "provenance": {
        "source": "https://modelscope.cn/mcp/servers/@ChromeDevTools/chrome-devtools-mcp",
        "checkedAt": "2026-12-25"
      },
      "notes": "采用官方第一种默认配置；另一种带 --channel=canary --headless=true --isolated=true 的配置不采用。"
    },
    "laiyelijingao/Agentic_Document_Processing_MCP": {
      "status": "ready",
      "registryName": "adp",
      "transport": "stdio",
      "runtime": {
        "kind": "npx",
        "label": "Node.js + npx",
        "note": "需要本机有 Node.js 18+ 与 npx；首次运行会从 npm 下载该 MCP 包，需要联网。"
      },
      "command": "npx",
      "args": [
        "-y",
        "@laiye-adp/mcp"
      ],
      "env": {
        "API_SOURCE": "modelscope"
      },
      "inputs": [
        {
          "key": "ADP_API_KEY",
          "label": "来也 ADP API Key",
          "required": true,
          "secret": true,
          "description": "注册来也 ADP 后获取的 API Key。"
        }
      ],
      "auth": {
        "kind": "api-key",
        "note": "官方 ServerConfig 通过 ADP_API_KEY 传密钥，API_SOURCE 固定为 modelscope。"
      },
      "provenance": {
        "source": "https://modelscope.cn/mcp/servers/laiyelijingao/Agentic_Document_Processing_MCP",
        "checkedAt": "2026-12-25"
      }
    },
    "antvis/mcp-server-chart": {
      "status": "ready",
      "registryName": "mcp-server-chart",
      "transport": "stdio",
      "runtime": {
        "kind": "npx",
        "label": "Node.js + npx",
        "note": "需要本机有 Node.js 18+ 与 npx；首次运行会从 npm 下载该 MCP 包，需要联网。"
      },
      "command": "npx",
      "args": [
        "-y",
        "@antv/mcp-server-chart"
      ],
      "inputs": [],
      "auth": {
        "kind": "none",
        "note": "无需凭据即可启动。"
      },
      "provenance": {
        "source": "https://modelscope.cn/mcp/servers/antvis/mcp-server-chart",
        "checkedAt": "2026-12-25"
      },
      "notes": "采用官方默认配置（无必需环境变量）；SERVICE_ID、VIS_REQUEST_SERVER 只在自建私有部署时需要。"
    },
    "MemTensor/MemoryOperatingSystem": {
      "status": "ready",
      "registryName": "memos-api-mcp",
      "transport": "stdio",
      "runtime": {
        "kind": "npx",
        "label": "Node.js + npx",
        "note": "需要本机有 Node.js 18+ 与 npx；首次运行会从 npm 下载该 MCP 包，需要联网。"
      },
      "command": "npx",
      "args": [
        "-y",
        "@memtensor/memos-api-mcp@latest"
      ],
      "env": {
        "MEMOS_CHANNEL": "MODELSCOPE"
      },
      "inputs": [
        {
          "key": "MEMOS_API_KEY",
          "label": "MemOS API Key",
          "required": true,
          "secret": true,
          "description": "在 MemOS 控制台申请：https://memos-dashboard.openmem.net/cn/apikeys/"
        },
        {
          "key": "MEMOS_USER_ID",
          "label": "MemOS 用户标识",
          "required": true,
          "placeholder": "自行填写，用于识别你的身份",
          "description": "用于识别用户身份的唯一标识，可自行填写。"
        }
      ],
      "auth": {
        "kind": "api-key",
        "note": "MEMOS_API_KEY 必填；MEMOS_CHANNEL 固定为 MODELSCOPE；MEMOS_USER_ID 必填。"
      },
      "provenance": {
        "source": "https://modelscope.cn/mcp/servers/MemTensor/MemoryOperatingSystem",
        "checkedAt": "2026-12-25"
      }
    },
    "@open-dingtalk/dingtalk-mcp": {
      "status": "ready",
      "registryName": "dingtalk-mcp",
      "transport": "stdio",
      "runtime": {
        "kind": "npx",
        "label": "Node.js + npx",
        "note": "需要本机有 Node.js 18+ 与 npx；首次运行会从 npm 下载该 MCP 包，需要联网。"
      },
      "command": "npx",
      "args": [
        "-y",
        "dingtalk-mcp@latest"
      ],
      "env": {
        "ACTIVE_PROFILES": "dingtalk-contacts,dingtalk-calendar"
      },
      "inputs": [
        {
          "key": "DINGTALK_Client_ID",
          "label": "钉钉应用 Client ID",
          "required": true,
          "description": "钉钉开放平台应用的 Client ID。"
        },
        {
          "key": "DINGTALK_Client_Secret",
          "label": "钉钉应用 Client Secret",
          "required": true,
          "secret": true,
          "description": "钉钉开放平台应用的 Client Secret；请妥善保管。"
        }
      ],
      "auth": {
        "kind": "api-key",
        "note": "官方 EnvSchema 将凭据标为可空占位，实际连接需要钉钉应用 Client ID 与 Client Secret；ACTIVE_PROFILES 默认启用通讯录与日历。"
      },
      "provenance": {
        "source": "https://modelscope.cn/mcp/servers/@open-dingtalk/dingtalk-mcp",
        "checkedAt": "2026-12-25"
      }
    },
    "tencent/11698": {
      "status": "ready",
      "registryName": "cloudbase",
      "transport": "stdio",
      "runtime": {
        "kind": "npx",
        "label": "Node.js + npx",
        "note": "需要本机有 Node.js 18+ 与 npx；首次运行会从 npm 下载该 MCP 包，需要联网。"
      },
      "command": "npx",
      "args": [
        "-y",
        "@cloudbase/npm-launcher@1.3.0",
        "@cloudbase/cloudbase-mcp@latest"
      ],
      "inputs": [],
      "auth": {
        "kind": "login",
        "note": "无需在清单里填密钥；需要已开通的腾讯云 CloudBase 环境，首次使用时按官方工具提示在浏览器完成登录授权。"
      },
      "provenance": {
        "source": "https://cloud.tencent.com/developer/mcp/server/11698",
        "upstream": "https://github.com/TencentCloudBase/CloudBase-AI-ToolKit",
        "checkedAt": "2026-12-25"
      },
      "notes": "采用官方 README 的 npx 配置。"
    },
    "tencent/10195": {
      "status": "ready",
      "registryName": "mysql",
      "transport": "stdio",
      "runtime": {
        "kind": "uvx",
        "label": "uv（uvx）",
        "note": "需要本机安装 uv（提供 uvx 命令）；首次运行会从 PyPI 下载并隔离运行该 MCP 包，需要联网。"
      },
      "command": "uvx",
      "args": [
        "--from",
        "mysql-mcp-server",
        "mysql_mcp_server"
      ],
      "inputs": [
        {
          "key": "MYSQL_HOST",
          "label": "MySQL 主机",
          "required": true,
          "placeholder": "localhost"
        },
        {
          "key": "MYSQL_PORT",
          "label": "MySQL 端口",
          "required": true,
          "default": "3306"
        },
        {
          "key": "MYSQL_USER",
          "label": "MySQL 用户名",
          "required": true
        },
        {
          "key": "MYSQL_PASSWORD",
          "label": "MySQL 密码",
          "required": true,
          "secret": true
        },
        {
          "key": "MYSQL_DATABASE",
          "label": "MySQL 数据库名",
          "required": true
        }
      ],
      "auth": {
        "kind": "database",
        "note": "连接信息全部来自官方 mcpParams：MYSQL_HOST、MYSQL_PORT、MYSQL_USER、MYSQL_PASSWORD、MYSQL_DATABASE。"
      },
      "provenance": {
        "source": "https://cloud.tencent.com/developer/mcp/server/10195",
        "upstream": "https://github.com/designcomputer/mysql_mcp_server",
        "checkedAt": "2026-12-25"
      }
    },
    "tencent/10011": {
      "status": "ready",
      "registryName": "edgeone-pages",
      "transport": "stdio",
      "runtime": {
        "kind": "npx",
        "label": "Node.js + npx",
        "note": "需要本机有 Node.js 18+ 与 npx；首次运行会从 npm 下载该 MCP 包，需要联网。"
      },
      "command": "npx",
      "args": [
        "edgeone-pages-mcp@latest"
      ],
      "inputs": [
        {
          "key": "EDGEONE_PAGES_API_TOKEN",
          "label": "EdgeOne Pages API Token（可选）",
          "required": false,
          "secret": true,
          "description": "需要把文件夹或 ZIP 部署到 EdgeOne Pages 时使用；不填仍可使用其余工具。"
        },
        {
          "key": "EDGEONE_PAGES_PROJECT_NAME",
          "label": "EdgeOne Pages 项目名（可选）",
          "required": false,
          "description": "留空则新建项目；填项目名则更新已有项目。"
        }
      ],
      "auth": {
        "kind": "api-key",
        "note": "官方标注 API Token 与项目名均为可选环境变量；只有部署能力需要 Token。"
      },
      "provenance": {
        "source": "https://cloud.tencent.com/developer/mcp/server/10011",
        "upstream": "https://github.com/TencentEdgeOne/edgeone-pages-mcp",
        "checkedAt": "2026-12-25"
      }
    },
    "tencent/11721": {
      "status": "ready",
      "registryName": "tdesign-mcp-server",
      "transport": "stdio",
      "runtime": {
        "kind": "npx",
        "label": "Node.js + npx",
        "note": "需要本机有 Node.js 18+ 与 npx；首次运行会从 npm 下载该 MCP 包，需要联网。"
      },
      "command": "npx",
      "args": [
        "-y",
        "tdesign-mcp-server"
      ],
      "inputs": [],
      "auth": {
        "kind": "none",
        "note": "无需凭据即可启动。"
      },
      "provenance": {
        "source": "https://cloud.tencent.com/developer/mcp/server/11721",
        "upstream": "https://cnb.cool/tencent/tdesign/tdesign-mcp-server",
        "checkedAt": "2026-12-25"
      }
    },
    "tencent/10919": {
      "status": "unavailable",
      "reason": "官方 README 仅提供 git clone 源码、创建 uv 虚拟环境、安装依赖并手写 .env 的本机部署步骤，没有可直接启动的发布包或 npx/uvx 入口。",
      "provenance": {
        "source": "https://cloud.tencent.com/developer/mcp/server/10919",
        "checkedAt": "2026-12-25"
      }
    },
    "tencent/11474": {
      "status": "ready",
      "registryName": "mcp-server-tapd",
      "transport": "stdio",
      "runtime": {
        "kind": "uvx",
        "label": "uv（uvx）",
        "note": "需要本机安装 uv（提供 uvx 命令）；首次运行会从 PyPI 下载并隔离运行该 MCP 包，需要联网。"
      },
      "command": "uvx",
      "args": [
        "mcp-server-tapd"
      ],
      "env": {
        "TAPD_API_BASE_URL": "https://api.tapd.cn",
        "TAPD_BASE_URL": "https://www.tapd.cn"
      },
      "inputs": [
        {
          "key": "TAPD_ACCESS_TOKEN",
          "label": "TAPD 个人访问令牌",
          "required": true,
          "secret": true,
          "description": "TAPD「我的设置 → 个人访问令牌」创建，官方推荐方式。"
        }
      ],
      "auth": {
        "kind": "api-key",
        "note": "清单采用官方推荐的个人令牌 TAPD_ACCESS_TOKEN。官方也支持 TAPD_API_USER + TAPD_API_PASSWORD 账号密码方式，可在添加后到插件设置中改用。"
      },
      "provenance": {
        "source": "https://cloud.tencent.com/developer/mcp/server/11474",
        "checkedAt": "2026-12-25"
      }
    },
    "tencent/11803": {
      "status": "ready",
      "registryName": "tencent-docs",
      "transport": "http",
      "runtime": {
        "kind": "remote",
        "label": "远程 MCP（无需本地运行时）"
      },
      "url": "https://docs.qq.com/openapi/mcp",
      "headers": {
        "Authorization": "${TENCENT_DOCS_TOKEN}"
      },
      "inputs": [
        {
          "key": "TENCENT_DOCS_TOKEN",
          "label": "腾讯文档 MCP Token",
          "required": true,
          "secret": true,
          "description": "腾讯文档开放平台申请的 MCP Token；官方配置把 Token 值直接放在 Authorization 请求头。"
        }
      ],
      "auth": {
        "kind": "api-key",
        "note": "远程 Streamable HTTP；请求头 Authorization: <TENCENT_DOCS_TOKEN>（官方示例没有 Bearer 前缀）。"
      },
      "provenance": {
        "source": "https://cloud.tencent.com/developer/mcp/server/11803",
        "checkedAt": "2026-12-25"
      }
    },
    "tencent/10039": {
      "status": "unavailable",
      "reason": "官方步骤需要本机 Python 环境、特定版本 chromedriver，并先用手机号交互登录小红书；没有可直接启动的托管包，无法安全一键完成。",
      "provenance": {
        "source": "https://cloud.tencent.com/developer/mcp/server/10039",
        "checkedAt": "2026-12-25"
      }
    },
    "tencent/10854": {
      "status": "ready",
      "registryName": "wecom",
      "transport": "stdio",
      "runtime": {
        "kind": "uvx",
        "label": "uv（uvx）",
        "note": "需要本机安装 uv（提供 uvx 命令）；首次运行会从 PyPI 下载并隔离运行该 MCP 包，需要联网。"
      },
      "command": "uvx",
      "args": [
        "wecom-bot-mcp-server"
      ],
      "inputs": [
        {
          "key": "WECOM_WEBHOOK_URL",
          "label": "企业微信群机器人 Webhook",
          "required": true,
          "secret": true,
          "description": "群机器人 Webhook 地址（https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=...）。"
        }
      ],
      "auth": {
        "kind": "webhook",
        "note": "官方 mcpParams：WECOM_WEBHOOK_URL 必填，形如企业微信群机器人 Webhook。"
      },
      "provenance": {
        "source": "https://cloud.tencent.com/developer/mcp/server/10854",
        "upstream": "https://github.com/loonghao/wecom-bot-mcp-server",
        "checkedAt": "2026-12-25"
      }
    },
    "tencent/10018": {
      "status": "ready",
      "registryName": "figma-developer-mcp",
      "transport": "stdio",
      "runtime": {
        "kind": "npx",
        "label": "Node.js + npx",
        "note": "需要本机有 Node.js 18+ 与 npx；首次运行会从 npm 下载该 MCP 包，需要联网。"
      },
      "command": "npx",
      "args": [
        "-y",
        "figma-developer-mcp",
        "--figma-api-key=${FIGMA_API_KEY}",
        "--stdio"
      ],
      "inputs": [
        {
          "key": "FIGMA_API_KEY",
          "label": "Figma API Key",
          "required": true,
          "secret": true,
          "description": "Figma 个人访问令牌（读取设计文件所需）。"
        }
      ],
      "auth": {
        "kind": "api-key",
        "note": "官方配置通过命令行参数 --figma-api-key 传入，客户端会替换 ${FIGMA_API_KEY} 占位符。"
      },
      "provenance": {
        "source": "https://cloud.tencent.com/developer/mcp/server/10018",
        "upstream": "https://github.com/GLips/Figma-Context-MCP",
        "checkedAt": "2026-12-25"
      }
    },
    "tencent/11470": {
      "status": "ready",
      "registryName": "mcp-server-weread",
      "transport": "stdio",
      "runtime": {
        "kind": "npx",
        "label": "Node.js + npx",
        "note": "需要本机有 Node.js 18+ 与 npx；首次运行会从 npm 下载该 MCP 包，需要联网。"
      },
      "command": "npx",
      "args": [
        "-y",
        "mcp-server-weread"
      ],
      "inputs": [
        {
          "key": "WEREAD_COOKIE",
          "label": "微信读书 Cookie",
          "required": true,
          "secret": true,
          "description": "官方方式 2：直接提供微信读书 Cookie。官方也支持 Cookie Cloud（CC_URL/CC_ID/CC_PASSWORD），可添加后在插件设置中改用。"
        }
      ],
      "auth": {
        "kind": "cookie",
        "note": "采用官方直接 Cookie 配置 WEREAD_COOKIE；另有 Cookie Cloud 三变量方案。"
      },
      "provenance": {
        "source": "https://cloud.tencent.com/developer/mcp/server/11470",
        "upstream": "https://github.com/ChenyqThu/mcp-server-weread",
        "checkedAt": "2026-12-25"
      }
    },
    "tencent/10012": {
      "status": "ready",
      "registryName": "time",
      "transport": "stdio",
      "runtime": {
        "kind": "uvx",
        "label": "uv（uvx）",
        "note": "需要本机安装 uv（提供 uvx 命令）；首次运行会从 PyPI 下载并隔离运行该 MCP 包，需要联网。"
      },
      "command": "uvx",
      "args": [
        "mcp-server-time"
      ],
      "inputs": [],
      "auth": {
        "kind": "none",
        "note": "无需凭据即可启动。"
      },
      "provenance": {
        "source": "https://cloud.tencent.com/developer/mcp/server/10012",
        "upstream": "https://github.com/modelcontextprotocol/servers/tree/main/src/time",
        "checkedAt": "2026-12-25"
      },
      "notes": "采用官方 uvx 配置；LOCAL_TIMEZONE 可按需在插件设置里补充。"
    },
    "tencent/11710": {
      "status": "unavailable",
      "reason": "腾讯云 MCP 广场原详情页在核对时返回 HTTP 404（条目已下线），没有可核验的官方配置。",
      "provenance": {
        "source": "https://cloud.tencent.com/developer/mcp/server/11710",
        "checkedAt": "2026-12-25"
      }
    },
    "tencent/11143": {
      "status": "ready",
      "registryName": "feishu-mcp",
      "transport": "stdio",
      "runtime": {
        "kind": "npx",
        "label": "Node.js + npx",
        "note": "需要本机有 Node.js 18+ 与 npx；首次运行会从 npm 下载该 MCP 包，需要联网。"
      },
      "command": "npx",
      "args": [
        "-y",
        "feishu-mcp",
        "--stdio"
      ],
      "env": {
        "FEISHU_AUTH_TYPE": "tenant"
      },
      "inputs": [
        {
          "key": "FEISHU_APP_ID",
          "label": "飞书应用 App ID",
          "required": true,
          "description": "飞书开放平台自建应用的 App ID（cli_xxx）。"
        },
        {
          "key": "FEISHU_APP_SECRET",
          "label": "飞书应用 App Secret",
          "required": true,
          "secret": true,
          "description": "飞书开放平台自建应用的 App Secret。"
        }
      ],
      "auth": {
        "kind": "api-key",
        "note": "FEISHU_APP_ID、FEISHU_APP_SECRET 必填；FEISHU_AUTH_TYPE 默认 tenant，需要以用户身份授权时可改为 user。"
      },
      "provenance": {
        "source": "https://cloud.tencent.com/developer/mcp/server/11143",
        "upstream": "https://github.com/cso1z/feishu-mcp",
        "checkedAt": "2026-12-25"
      }
    },
    "tencent/11602": {
      "status": "unavailable",
      "reason": "腾讯云 MCP 广场原详情页在核对时返回 HTTP 404（条目已下线），没有可核验的官方配置。",
      "provenance": {
        "source": "https://cloud.tencent.com/developer/mcp/server/11602",
        "checkedAt": "2026-12-25"
      }
    },
    "tencent/10268": {
      "status": "ready",
      "registryName": "playwright-executeautomation",
      "transport": "stdio",
      "runtime": {
        "kind": "npx",
        "label": "Node.js + npx",
        "note": "需要本机有 Node.js 18+ 与 npx；首次运行会从 npm 下载该 MCP 包，需要联网。"
      },
      "command": "npx",
      "args": [
        "-y",
        "@executeautomation/playwright-mcp-server"
      ],
      "inputs": [],
      "auth": {
        "kind": "none",
        "note": "无需凭据即可启动。"
      },
      "provenance": {
        "source": "https://cloud.tencent.com/developer/mcp/server/10268",
        "upstream": "https://github.com/executeautomation/mcp-playwright",
        "checkedAt": "2026-12-25"
      },
      "notes": "官方 README 的 stdio 配置；首次使用浏览器工具可能自动下载浏览器，需要联网。"
    },
    "tencent/11764": {
      "status": "ready",
      "registryName": "yuanbao-search",
      "transport": "http",
      "runtime": {
        "kind": "remote",
        "label": "远程 MCP（无需本地运行时）"
      },
      "url": "https://api.wsa.cloud.tencent.com/Mcp",
      "headers": {
        "Authorization": "Bearer ${WSA_API_KEY}"
      },
      "inputs": [
        {
          "key": "WSA_API_KEY",
          "label": "元宝搜索 API KEY",
          "required": true,
          "secret": true,
          "description": "在腾讯云元宝搜索控制台（wsapi）开通服务后创建的 API KEY。"
        }
      ],
      "auth": {
        "kind": "api-key",
        "note": "远程 Streamable HTTP；请求头 Authorization: Bearer <WSA_API_KEY>。"
      },
      "provenance": {
        "source": "https://cloud.tencent.com/developer/mcp/server/11764",
        "checkedAt": "2026-12-25"
      }
    },
    "tencent/11149": {
      "status": "unavailable",
      "reason": "官方 README 只给出 git clone 后在本地构建、以 build/index.js 绝对路径启动的方式，未提供可直接运行的已发布包。",
      "provenance": {
        "source": "https://cloud.tencent.com/developer/mcp/server/11149",
        "checkedAt": "2026-12-25"
      }
    },
    "tencent/10196": {
      "status": "ready",
      "registryName": "automata-playwright",
      "transport": "stdio",
      "runtime": {
        "kind": "npx",
        "label": "Node.js + npx",
        "note": "需要本机有 Node.js 18+ 与 npx；首次运行会从 npm 下载该 MCP 包，需要联网。"
      },
      "command": "npx",
      "args": [
        "-y",
        "@automatalabs/mcp-server-playwright"
      ],
      "inputs": [],
      "auth": {
        "kind": "none",
        "note": "无需凭据即可启动。"
      },
      "provenance": {
        "source": "https://cloud.tencent.com/developer/mcp/server/10196",
        "upstream": "https://github.com/Automata-Labs-team/MCP-Server-Playwright",
        "checkedAt": "2026-12-25"
      },
      "notes": "采用官方 README 的 stdio 配置；与 Playwright 官方/ExecuteAutomation 包不同，因此本地名区分。"
    },
    "tencent/10007": {
      "status": "unavailable",
      "reason": "腾讯云 MCP 广场原详情页在核对时返回 HTTP 404（条目已下线），没有可核验的官方配置。",
      "provenance": {
        "source": "https://cloud.tencent.com/developer/mcp/server/10007",
        "checkedAt": "2026-12-25"
      }
    },
    "tencent/11555": {
      "status": "unavailable",
      "reason": "腾讯云 MCP 广场原详情页在核对时返回 HTTP 404（条目已下线），没有可核验的官方配置。",
      "provenance": {
        "source": "https://cloud.tencent.com/developer/mcp/server/11555",
        "checkedAt": "2026-12-25"
      }
    },
    "tencent/10047": {
      "status": "unavailable",
      "reason": "腾讯云 MCP 广场原详情页在核对时返回 HTTP 404（条目已下线），没有可核验的官方配置。",
      "provenance": {
        "source": "https://cloud.tencent.com/developer/mcp/server/10047",
        "checkedAt": "2026-12-25"
      }
    },
    "tencent/10590": {
      "status": "ready",
      "registryName": "excel",
      "transport": "stdio",
      "runtime": {
        "kind": "npx",
        "label": "Node.js + npx",
        "note": "需要本机有 Node.js 18+ 与 npx；首次运行会从 npm 下载该 MCP 包，需要联网。"
      },
      "command": "npx",
      "args": [
        "--yes",
        "@zhiweixu/excel-mcp-server"
      ],
      "inputs": [
        {
          "key": "LOG_PATH",
          "label": "日志目录（可选）",
          "required": false,
          "description": "官方示例中的 LOG_PATH：可访问的绝对路径；不填使用服务默认值。"
        }
      ],
      "auth": {
        "kind": "none",
        "note": "无需凭据；采用官方 npx 配置，LOG_PATH 为可选环境变量。"
      },
      "provenance": {
        "source": "https://cloud.tencent.com/developer/mcp/server/10590",
        "upstream": "https://github.com/zhiwei5576/excel-mcp-server",
        "checkedAt": "2026-12-25"
      }
    },
    "tencent/10175": {
      "status": "unavailable",
      "reason": "腾讯云 MCP 广场原详情页在核对时返回 HTTP 404（条目已下线），没有可核验的官方配置。",
      "provenance": {
        "source": "https://cloud.tencent.com/developer/mcp/server/10175",
        "checkedAt": "2026-12-25"
      }
    },
    "tencent/10034": {
      "status": "ready",
      "registryName": "brave-search",
      "transport": "stdio",
      "runtime": {
        "kind": "npx",
        "label": "Node.js + npx",
        "note": "需要本机有 Node.js 18+ 与 npx；首次运行会从 npm 下载该 MCP 包，需要联网。"
      },
      "command": "npx",
      "args": [
        "-y",
        "@modelcontextprotocol/server-brave-search"
      ],
      "inputs": [
        {
          "key": "BRAVE_API_KEY",
          "label": "Brave Search API Key",
          "required": true,
          "secret": true,
          "description": "Brave Search API 订阅密钥；官方 mcpParams 标为必填。"
        }
      ],
      "auth": {
        "kind": "api-key",
        "note": "官方 npx 配置通过 BRAVE_API_KEY 环境变量传入密钥（官方还提供 Docker 方式）。"
      },
      "provenance": {
        "source": "https://cloud.tencent.com/developer/mcp/server/10034",
        "upstream": "https://github.com/modelcontextprotocol/servers-archived/tree/main/src/brave-search",
        "checkedAt": "2026-12-25"
      }
    },
    "tencent/11471": {
      "status": "ready",
      "registryName": "tencent-lbs",
      "transport": "http",
      "runtime": {
        "kind": "remote",
        "label": "远程 MCP（无需本地运行时）"
      },
      "url": "https://mcp.map.qq.com/mcp?key=${LBS_KEY}&format=0",
      "inputs": [
        {
          "key": "LBS_KEY",
          "label": "腾讯位置服务 Key",
          "required": true,
          "secret": true,
          "description": "腾讯位置服务控制台创建的 Key，需开启 WebServiceAPI 功能。"
        }
      ],
      "auth": {
        "kind": "api-key",
        "note": "官方开发指南的 Streamable HTTP 地址为 https://mcp.map.qq.com/mcp?key=<YourKey>&format=0；key 必填。"
      },
      "provenance": {
        "source": "https://cloud.tencent.com/developer/mcp/server/11471",
        "upstream": "https://lbs.qq.com/service/MCPServer/MCPServerGuide/userGuide",
        "checkedAt": "2026-12-25"
      }
    },
    "tencent/10208": {
      "status": "unavailable",
      "reason": "该 MCP 依赖本机安装并授权的 IDA Pro，需要 pip 安装插件并执行图形环境安装步骤，不是可直接一键启动的通用服务。",
      "provenance": {
        "source": "https://cloud.tencent.com/developer/mcp/server/10208",
        "checkedAt": "2026-12-25"
      }
    },
    "tencent/10242": {
      "status": "unavailable",
      "reason": "腾讯云 MCP 广场原详情页在核对时返回 HTTP 404（条目已下线），没有可核验的官方配置。",
      "provenance": {
        "source": "https://cloud.tencent.com/developer/mcp/server/10242",
        "checkedAt": "2026-12-25"
      }
    },
    "tencent/11180": {
      "status": "unavailable",
      "reason": "腾讯云 MCP 广场原详情页在核对时返回 HTTP 404（条目已下线），没有可核验的官方配置。",
      "provenance": {
        "source": "https://cloud.tencent.com/developer/mcp/server/11180",
        "checkedAt": "2026-12-25"
      }
    },
    "tencent/10019": {
      "status": "ready",
      "registryName": "mastergo-magic-mcp",
      "transport": "stdio",
      "runtime": {
        "kind": "npx",
        "label": "Node.js + npx",
        "note": "需要本机有 Node.js 18+ 与 npx；首次运行会从 npm 下载该 MCP 包，需要联网。"
      },
      "command": "npx",
      "args": [
        "-y",
        "@mastergo/magic-mcp",
        "--token=${MASTERGO_TOKEN}",
        "--url=https://mastergo.com"
      ],
      "inputs": [
        {
          "key": "MASTERGO_TOKEN",
          "label": "MasterGo 访问令牌",
          "required": true,
          "secret": true,
          "description": "MasterGo 个人访问令牌；官方示例通过 --token 参数传入。"
        }
      ],
      "auth": {
        "kind": "api-key",
        "note": "官方 npx 配置：--token 传个人令牌，--url=https://mastergo.com。"
      },
      "provenance": {
        "source": "https://cloud.tencent.com/developer/mcp/server/10019",
        "upstream": "https://github.com/mastergo-design/mastergo-magic-mcp",
        "checkedAt": "2026-12-25"
      }
    }
  }
};
