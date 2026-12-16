// The DeepSeek Harness **desktop app** as an engine, driven the same way as the `dsh` CLI: its own bundled CLI over ACP
// stdio. Nothing about the protocol is new — this file only says which executable to run. Spawn args, the model config
// option, resume, prompts and the connection check all come from deepseekSupport, so there is one ACP implementation.
//
// Why a driver entry of its own rather than a second instance of `deepseekAgent`: the registry keys drivers by
// driverKind (`server/harness/registry.ts`: `new Map(drivers.map((d) => [d.driverKind, d]))`), so two entries sharing a
// kind overwrite each other — the person would end up with one card for two different executables.
import { tmpdir } from "node:os";

import { DSH_DESKTOP_DOWNLOAD_URL, resolveDshDesktopCli } from "../../engine/dsh-desktop.ts";
import { createAcpDriver, type AcpConfig, type AcpSupport } from "./core.ts";
import { DEEPSEEK_MODELS, deepseekSupport, fetchDeepSeekCatalog, rememberDshVersion } from "./deepseek.ts";

export const DSH_DESKTOP_DRIVER_KIND = "dshDesktop";
export const DSH_DESKTOP_DISPLAY_NAME = "DeepSeek Harness Desktop";

/** The executable this instance runs: an explicit `cli` first (Set CLI), else the app's own copy on this computer. */
export function dshDesktopCliOf(
  config: Pick<AcpConfig, "cli">,
  env: Record<string, string | undefined> = process.env,
): string | null {
  const chosen = config.cli.trim();
  return chosen ? chosen : resolveDshDesktopCli({ env });
}

/** The app's own copy filled in as `cli`, so create, --version, spawn and the catalog all run one executable. A person
 *  who typed a path keeps theirs; an app that is not installed leaves it empty and the snapshot says why. */
function withDesktopCli(config: AcpConfig): AcpConfig {
  return config.cli.trim() ? config : { ...config, cli: resolveDshDesktopCli() ?? "" };
}

export const dshDesktopSupport: AcpSupport = {
  ...deepseekSupport,
  driverKind: DSH_DESKTOP_DRIVER_KIND,
  displayName: DSH_DESKTOP_DISPLAY_NAME,
  // A GUI-installed engine has no first-party cloud catalog of MengBot's: it is the person's own app.
  access: "custom",
  models: DEEPSEEK_MODELS,
  // No PATH default: an empty `cli` means "the app's copy", never "whichever dsh is on PATH" — that is the other card.
  defaultCli: "",
  // The app updates itself; npm cannot update it, so the only install route offered is the vendor's own download page.
  install: { docsUrl: DSH_DESKTOP_DOWNLOAD_URL },
  resolveModels: (env, config) => {
    const cli = dshDesktopCliOf(config, env);
    // No app, no catalog to ask: keep the fixed list, never probe another `dsh` that happens to be on PATH.
    return cli ? fetchDeepSeekCatalog(cli, env, tmpdir()) : Promise.resolve(DEEPSEEK_MODELS);
  },
  resolveModelsOnCreate: false,
};

const AcpDesktopDriver = createAcpDriver(dshDesktopSupport);

/** DeepSeek Harness Desktop over the ACP its bundled CLI speaks. */
export const DeepSeekDesktopDriver: typeof AcpDesktopDriver = {
  ...AcpDesktopDriver,
  decodeConfig: (raw) => withDesktopCli(AcpDesktopDriver.decodeConfig(raw)),
  defaultConfig: () => withDesktopCli(AcpDesktopDriver.defaultConfig()),
  // The CLI entry learns its version in resolveCommand; this one reads it from the same --version its status shows, so
  // the native-image route patch is handed to exactly the copies new enough to read it, and to no other.
  async create(input) {
    const instance = await AcpDesktopDriver.create(input);
    return {
      ...instance,
      async snapshot() {
        const snapshot = await instance.snapshot();
        if (snapshot.version && input.config.cli) rememberDshVersion(input.config.cli, snapshot.version);
        return snapshot;
      },
    };
  },
};
