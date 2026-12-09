import type { NetworkInterfaceInfoIPv4 } from "node:os";
import { describe, expect, it } from "vitest";

import { companionEndpointCandidates, MAX_COMPANION_ENDPOINTS } from "../src/endpoints.ts";
import { lanAddresses } from "../src/listener.ts";

describe("companionEndpointCandidates", () => {
  it("puts tailnet, LAN, and Bonjour routes in that order", () => {
    expect(
      companionEndpointCandidates(
        8810,
        ["100.121.5.6", "192.168.1.42", "10.0.0.7"],
        "macbook.tail1234.ts.net",
        "mengbot-abcd1234.local",
      ),
    ).toEqual([
      { url: "http://macbook.tail1234.ts.net:8810", kind: "tailnet", priority: 100 },
      { url: "http://192.168.1.42:8810", kind: "lan", priority: 201 },
      { url: "http://10.0.0.7:8810", kind: "lan", priority: 202 },
      { url: "http://mengbot-abcd1234.local:8810", kind: "bonjour", priority: 300 },
    ]);
  });

  it("leads a Windows PC's LAN routes with its Wi-Fi address, not WSL's", () => {
    const ipv4 = (address: string, netmask = "255.255.255.0"): NetworkInterfaceInfoIPv4 => ({
      address, netmask, family: "IPv4", mac: "00:15:5d:00:00:01", internal: false, cidr: `${address}/24`,
    });
    const windows = lanAddresses({
      "vEthernet (WSL (Hyper-V firewall))": [ipv4("172.19.96.1", "255.255.240.0")],
      "Wi-Fi": [ipv4("192.168.1.34")],
    });
    const lan = companionEndpointCandidates(8810, windows, null, "miguel.local")
      .filter((endpoint) => endpoint.kind === "lan");
    expect(lan.map((endpoint) => endpoint.url)).toEqual(["http://192.168.1.34:8810", "http://172.19.96.1:8810"]);
  });

  it("keeps direct routes with no tailnet name to lead with", () => {
    expect(
      companionEndpointCandidates(8810, ["192.168.1.42"], null, "mengbot-abcd1234.local"),
    ).toEqual([
      { url: "http://192.168.1.42:8810", kind: "lan", priority: 200 },
      { url: "http://mengbot-abcd1234.local:8810", kind: "bonjour", priority: 300 },
    ]);
  });

  it("caps pathological interface lists without losing the Bonjour fallback", () => {
    const addresses = Array.from({ length: 20 }, (_, index) => `192.168.1.${index + 1}`);
    const endpoints = companionEndpointCandidates(8810, addresses, null, "mengbot-abcd1234.local");
    expect(endpoints).toHaveLength(MAX_COMPANION_ENDPOINTS);
    expect(endpoints[0]).toMatchObject({ kind: "lan", priority: 200 });
    expect(endpoints.at(-1)).toEqual({
      url: "http://mengbot-abcd1234.local:8810",
      kind: "bonjour",
      priority: 300,
    });
  });
});
