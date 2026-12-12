// Run: node experiments/account-direct/demo.mjs
// It starts the local mock gateway, performs the whole device flow, proves the token is one-shot, then
// revokes the device and proves the saved token is refused. Every printed token is masked.
import { createMockAccountServer } from "./lib/mock-server.mjs";
import { DeviceFlowError, maskToken } from "./lib/contract.mjs";
import { fetchAccountSnapshot, pollDeviceGrant, runDeviceFlow, startDeviceGrant } from "./lib/flow.mjs";

const line = (text) => console.log(text);

const server = await createMockAccountServer({ interval: 0.05 });
try {
  line(`mock gateway: ${server.url}`);
  line("");

  line("1) runDeviceFlow：start → 浏览器批准 → 轮询拿令牌");
  const result = await runDeviceFlow({
    apiBase: server.apiBase,
    allowLoopback: true,
    onCode: (grant) => {
      line(`   user_code=${grant.userCode}`);
      line(`   verification_uri=${grant.verificationUri}`);
      line(`   verification_uri_complete=${grant.verificationUriComplete ?? "（P0 未返回）"}`);
      line(`   有效期至 ${grant.expiresAt}`);
      setTimeout(() => server.approve(grant.userCode), 150);
    },
    onPending: ({ attempts }) => line(`   轮询 #${attempts}: 等待批准`),
  });
  line(`   token=${maskToken(result.token)}  user=${result.user.email ?? result.user.id}`);
  line("");

  line("2) 令牌只发一次：同一 device_code 再换一次");
  const grant = await startDeviceGrant({ apiBase: server.apiBase, allowLoopback: true });
  server.approve(grant.userCode);
  const first = await pollDeviceGrant({ apiBase: server.apiBase, deviceCode: grant.deviceCode });
  line(`   第一次 ${maskToken(first.token)}`);
  try {
    await pollDeviceGrant({ apiBase: server.apiBase, deviceCode: grant.deviceCode });
    throw new Error("第二次竟然又拿到了令牌");
  } catch (error) {
    if (!(error instanceof DeviceFlowError) || error.code !== "consumed") throw error;
    line("   第二次 409 / consumed，符合规格");
  }
  line("");

  line("3) 用令牌读模型与梦币余额");
  const snapshot = await fetchAccountSnapshot({ apiBase: server.apiBase, token: result.token });
  line(`   status=${snapshot.status} models=${snapshot.models.length} dreamcoin=${snapshot.dreamcoin} plan=${snapshot.plan}`);
  line("");

  line("4) 吊销设备后，旧令牌 401 → 需要重新授权");
  server.revoke(result.token);
  const revoked = await fetchAccountSnapshot({ apiBase: server.apiBase, token: result.token });
  line(`   status=${revoked.status} reason=${revoked.reason}`);
  line("");

  if (snapshot.status !== "ok" || snapshot.dreamcoin !== 1200 || revoked.status !== "reauth-required") {
    throw new Error("demo assertions failed");
  }
  line("PASS：mock 设备流、一次性令牌、余额读取、吊销后重授权全部通过");
} finally {
  await server.close();
}
