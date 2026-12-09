import { describe, expect, it } from "vitest";
import { phonePairingLink } from "../../shared/pairing-link";
import {
  companionPairingAddressText,
  companionPairingRoute,
  companionPairingRoutePin,
  companionPairingRoutePinAvailable,
} from "./companion-pairing";

describe("companionPairingRoute", () => {
  const token = `mb_pair_${"a".repeat(43)}`;

  const decodedEndpoints = (link: string) => {
    const encoded = new URL(link).searchParams.get("endpoints");
    if (!encoded) return null;
    const padded = encoded.replaceAll("-", "+").replaceAll("_", "/").padEnd(Math.ceil(encoded.length / 4) * 4, "=");
    return JSON.parse(Buffer.from(padded, "base64").toString("utf8"));
  };

  it("hands the phone this Wi-Fi's address and port for a local pairing", () => {
    const route = companionPairingRoute({
      port: 8810,
      tailnetName: "mac.tail1234.ts.net",
      lan: "192.168.1.42",
      hosts: ["mac.tail1234.ts.net", "192.168.1.42"],
      endpoints: [
        { url: "http://mac.tail1234.ts.net:8810", kind: "tailnet", priority: 100 },
        { url: "http://192.168.1.42:8810", kind: "lan", priority: 200 },
      ],
    }, "local");

    expect(route).toEqual({
      address: "192.168.1.42",
      port: 8810,
      hosts: ["192.168.1.42"],
      endpoints: [
        { url: "http://192.168.1.42:8810", kind: "lan", priority: 0 },
      ],
    });
    const link = phonePairingLink({ ...route!, code: "004209", token });
    const url = new URL(link!);
    expect(url.searchParams.get("address")).toBe("192.168.1.42:8810");
    expect(url.searchParams.get("hosts")).toBe("192.168.1.42");
    expect(url.searchParams.get("hosts")).not.toContain("tail1234.ts.net");
    expect(decodedEndpoints(link!)).toEqual([
      { url: "http://192.168.1.42:8810", kind: "lan", priority: 0 },
    ]);
    expect(companionPairingRoutePin({
      port: 8810,
      lan: "192.168.1.42",
      endpoints: [{ url: "http://192.168.1.42:8810", kind: "lan", priority: 200 }],
    }, "local")?.protectedEndpoint).toBeNull();
  });

  it("hands the phone the MagicDNS name and port for a Tailscale pairing", () => {
    const route = companionPairingRoute({
      port: 8810,
      tailnetName: "mac.tail1234.ts.net",
      lan: "192.168.1.42",
      hosts: ["mac.tail1234.ts.net", "192.168.1.42", "mengbot-aa.local"],
      endpoints: [
        { url: "http://mac.tail1234.ts.net:8810", kind: "tailnet", priority: 0 },
        { url: "http://192.168.1.42:8810", kind: "lan", priority: 100 },
        { url: "http://mengbot-aa.local:8810", kind: "bonjour", priority: 300 },
      ],
    }, "tailscale");

    expect(route).toMatchObject({
      address: "mac.tail1234.ts.net",
      port: 8810,
      hosts: ["mac.tail1234.ts.net"],
    });
    const link = phonePairingLink({ ...route!, code: "004209", token });
    expect(new URL(link!).searchParams.get("address")).toBe("mac.tail1234.ts.net:8810");
    expect(decodedEndpoints(link!)).toEqual([
      { url: "http://mac.tail1234.ts.net:8810", kind: "tailnet", priority: 0 },
    ]);
  });

  it("falls back to the tailnet name when no tailnet endpoint is advertised yet", () => {
    const route = companionPairingRoute({
      port: 8810,
      tailnetName: "mac.tail1234.ts.net",
      lan: "192.168.1.42",
    }, "tailscale");

    expect(route).toMatchObject({
      address: "mac.tail1234.ts.net",
      port: 8810,
      endpoints: [{ url: "http://mac.tail1234.ts.net:8810", kind: "tailnet", priority: 0 }],
    });
  });

  it("pins the tailnet transport instead of downgrading the live QR to this Wi-Fi", () => {
    const opened = {
      port: 8810,
      lan: "192.168.1.42",
      hosts: ["192.168.1.42"],
      endpoints: [
        { url: "http://mac.tail1234.ts.net:8810", kind: "tailnet" as const, priority: 0 },
        { url: "http://192.168.1.42:8810", kind: "lan" as const, priority: 200 },
      ],
    };
    const pin = companionPairingRoutePin(opened, "tailscale");
    expect(pin?.protectedEndpoint).toEqual({
      url: "http://mac.tail1234.ts.net:8810",
      kind: "tailnet",
      priority: 0,
    });
    expect(pin?.route).toMatchObject({
      address: "mac.tail1234.ts.net",
      port: 8810,
      hosts: ["mac.tail1234.ts.net"],
    });

    const withdrawn = {
      ...opened,
      endpoints: [{ url: "http://192.168.1.42:8810", kind: "lan" as const, priority: 200 }],
    };
    expect(companionPairingRoute(withdrawn, "tailscale")).toBeNull();
    expect(companionPairingRoutePinAvailable(withdrawn, pin!)).toBe(false);
    expect(pin?.route.endpoints?.map((endpoint) => endpoint.kind)).toEqual(["tailnet"]);
  });

  it("refuses a Tailscale label that is not a MagicDNS ts.net name", () => {
    expect(companionPairingRoute({
      port: 8810,
      tailnetName: "attacker.example",
      endpoints: [
        { url: "http://attacker.example:8810", kind: "tailnet", priority: 0 },
      ],
    }, "tailscale")).toBeNull();
  });

  it("refuses local pairing when no LAN or Bonjour route exists", () => {
    expect(companionPairingRoute({
      port: 8810,
      tailnetName: "mac.tail1234.ts.net",
      hosts: ["mac.tail1234.ts.net"],
      endpoints: [
        { url: "http://mac.tail1234.ts.net:8810", kind: "tailnet", priority: 100 },
      ],
    }, "local")).toBeNull();
  });

  it("keeps every local route behind the chosen one, tailnet excluded", () => {
    const route = companionPairingRoute({
      port: 8810,
      tailnetName: "mac.tail1234.ts.net",
      lan: "192.168.1.42",
      hosts: ["mac.tail1234.ts.net", "192.168.1.42", "mengbot-aa.local"],
      endpoints: [
        { url: "http://mac.tail1234.ts.net:8810", kind: "tailnet", priority: 0 },
        { url: "http://192.168.1.42:8810", kind: "lan", priority: 100 },
        { url: "http://mengbot-aa.local:8810", kind: "bonjour", priority: 300 },
      ],
    }, "local");

    expect(decodedEndpoints(phonePairingLink({ ...route!, code: "004209", token })!)).toEqual([
      { url: "http://192.168.1.42:8810", kind: "lan", priority: 0 },
      { url: "http://mengbot-aa.local:8810", kind: "bonjour", priority: 100 },
    ]);
  });

  it("uses an advertised Bonjour route when no LAN address is available", () => {
    const route = companionPairingRoute({
      port: 8810,
      hosts: ["mac.tail1234.ts.net", "mengbot-aa.local"],
      discovery: { advertising: true, name: "mengbot-aa.local" },
      endpoints: [
        { url: "http://mengbot-aa.local:8810", kind: "bonjour", priority: 300 },
      ],
    }, "local");

    expect(route?.address).toBe("mengbot-aa.local");
    expect(route?.hosts?.[0]).toBe("mengbot-aa.local");
    expect(route?.endpoints?.map((endpoint) => endpoint.kind)).toEqual(["bonjour"]);
  });

  it("does not treat an inactive synthetic Bonjour name as a reachable local route", () => {
    expect(companionPairingRoute({
      port: 8810,
      hosts: ["mac.tail1234.ts.net", "mengbot-aa.local"],
      discovery: { advertising: false, name: "mengbot-aa.local" },
      endpoints: [
        { url: "http://mengbot-aa.local:8810", kind: "bonjour", priority: 300 },
      ],
    }, "local")).toBeNull();
  });
});

describe("companionPairingAddressText", () => {
  it("writes every route as the host and port a phone types", () => {
    const lan = companionPairingRoute({
      port: 8810,
      lan: "192.168.1.42",
      endpoints: [{ url: "http://192.168.1.42:8810", kind: "lan", priority: 200 }],
    }, "local");
    expect(companionPairingAddressText(lan!)).toBe("192.168.1.42:8810");

    const tailnet = companionPairingRoute({
      port: 8810,
      tailnetName: "mac.tail1234.ts.net",
      endpoints: [{ url: "http://mac.tail1234.ts.net:8810", kind: "tailnet", priority: 100 }],
    }, "tailscale");
    expect(companionPairingAddressText(tailnet!)).toBe("mac.tail1234.ts.net:8810");
    expect(companionPairingAddressText({ address: "192.168.1.42", port: 8810 })).toBe("192.168.1.42:8810");
  });
});
