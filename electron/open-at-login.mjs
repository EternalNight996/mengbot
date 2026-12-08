// While this computer is lent, the app starts with the person's session, out of sight, so My Cloud's bots can use it
// again after a restart without anyone opening it. Lending only ever removes a login item it added, and only such a
// launch starts hidden: one the person set up themselves, here or in the system's settings, opens the window.
import fs from "node:fs";
import path from "node:path";

import { isStoreBuild } from "./store-data-dir.mjs";

export const HIDDEN_ARG = "--mb-hidden";
const MARK = "X-MengBot-Lending=true";
/** Windows keeps one Run entry per name, so the person's own entry has a name apart from lending's (the app's). */
const CHOSEN_NAME = "MengBot at login";

/** Desktop Entry Exec quoting: the path in double quotes, with ", `, $ and \ escaped. */
const quoted = (value) => `"${value.replace(/["`$\\]/g, (match) => `\\${match}`)}"`;

export function autostartEntry(exec, { lending = true } = {}) {
  return ["[Desktop Entry]", "Type=Application", "Name=MengBot", `Exec=${quoted(exec)}${lending ? ` ${HIDDEN_ARG}` : ""}`, "NoDisplay=true",
    "X-GNOME-Autostart-enabled=true", ...(lending ? [MARK] : []), ""].join("\n");
}

/**
 * `file`: where this app records that it added the login item (macOS, where a login item carries no arguments), and
 * that the person turned Open at login off (Windows, where lending then adds no entry of its own).
 * `follow(on)` keeps the login item in step with lending; `startedHidden()` says this launch came from it.
 * `chosen()` and `choose(on)`: the person's own login item, which opens the window and which lending never removes; on
 * Windows, whether Windows starts the app at sign-in at all, as its Startup apps list shows.
 */
export function createOpenAtLogin({ app, file, platform = process.platform, env = process.env, home, argv = process.argv, execPath = process.execPath,
  // A Microsoft Store (MSIX) build: Windows keeps its login item somewhere this app cannot write (see below).
  storeBuild = isStoreBuild() }) {
  const autostart = path.join(env.XDG_CONFIG_HOME || path.join(home, ".config"), "autostart", "mengbot.desktop");
  const saved = () => { try { return JSON.parse(fs.readFileSync(file, "utf8")) ?? {}; } catch { return {}; } };
  const store = (fields) => { try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify({ ...saved(), ...fields })); } catch {} };
  const added = () => saved().added === true;
  const remember = (value) => store({ added: value });
  /** Electron 43.7 on Windows: `openAtLogin` compares the Run entry's arguments with the `args` asked about (none by
   * default), so lending's `--mb-hidden` entry reads as off; `launchItems` lists the entries that start this executable,
   * each with its name, arguments and whether Task Manager has it enabled. */
  const windowsStartsApp = () => (app.getLoginItemSettings().launchItems ?? []).filter(item => item.enabled !== false);
  const ours = () => { try { return fs.readFileSync(autostart, "utf8").includes(MARK); } catch { return false; } };
  return {
    follow(on) {
      if (!app.isPackaged) return;
      // An MSIX build's HKCU\Software\Microsoft\Windows\CurrentVersion\Run writes land in the package's virtualized
      // store and start nothing, so lending adds no entry it could not keep (see choose() for what Store builds need).
      if (storeBuild) return;
      try {
        if (platform === "linux") {
          if (on && !fs.existsSync(autostart)) {
            fs.mkdirSync(path.dirname(autostart), { recursive: true });
            fs.writeFileSync(autostart, autostartEntry(env.APPIMAGE || execPath));
          } else if (!on && ours()) fs.rmSync(autostart, { force: true });
          return;
        }
        if (platform === "win32") {
          const settings = { args: [HIDDEN_ARG] };
          if (on && saved().declined === true) return;
          if (app.getLoginItemSettings(settings).openAtLogin !== on) app.setLoginItemSettings({ openAtLogin: on, ...settings });
          return;
        }
        const set = app.getLoginItemSettings().openAtLogin === true;
        if (on && !set) { app.setLoginItemSettings({ openAtLogin: true }); remember(true); }
        else if (!on && set && added()) { app.setLoginItemSettings({ openAtLogin: false }); remember(false); }
        else if (!set && added()) remember(false);
      } catch {}
    },
    /** A Store build offers no switch: the login item it could write starts nothing, so the row stays hidden. */
    available: () => app.isPackaged && !storeBuild,
    chosen() {
      if (storeBuild) return false;
      try {
        if (platform === "linux") return fs.existsSync(autostart) && !ours();
        if (platform === "win32") return windowsStartsApp().length > 0;
        return app.getLoginItemSettings().openAtLogin === true && !added();
      } catch { return false; }
    },
    /** Undefined where it worked, or `{ ok: false, reason: "store" }` where Windows has to be asked instead. */
    choose(on) {
      if (!app.isPackaged) return;
      // MSIX has no Run entry to write: setLoginItemSettings would report nothing and change nothing, so a Store build
      // must not call it. TODO VERIFY: the Store-correct switch is WinRT's
      // Windows.ApplicationModel.StartupTask.getAsync(id).requestEnableAsync()/disable(), which has no Electron API; it
      // needs a native or WinRT bridge. Until that exists this reports that nothing was enabled rather than success.
      if (storeBuild) return { ok: false, reason: "store" };
      if (platform === "linux") {
        if (on) {
          fs.mkdirSync(path.dirname(autostart), { recursive: true });
          fs.writeFileSync(autostart, autostartEntry(env.APPIMAGE || execPath, { lending: false }));
        } else if (!ours()) fs.rmSync(autostart, { force: true });
        return;
      }
      if (platform === "win32") {
        if (on) app.setLoginItemSettings({ openAtLogin: true, args: [], name: CHOSEN_NAME });
        else for (const item of windowsStartsApp()) app.setLoginItemSettings({ openAtLogin: false, args: item.args ?? [], name: item.name });
        store({ declined: !on });
        return;
      }
      app.setLoginItemSettings({ openAtLogin: on });
      remember(false);
    },
    startedHidden() {
      if (platform === "darwin") {
        try { return app.getLoginItemSettings().wasOpenedAtLogin === true && added(); } catch { return false; }
      }
      return argv.includes(HIDDEN_ARG);
    },
  };
}

/** Settings' switch, on this computer's own page or My Cloud's page once it is home (`guard`); `changed` redraws the
 * app menu's item. */
export function installOpenAtLogin({ ipcMain, guard, loginItem, changed }) {
  const state = () => ({ available: loginItem.available(), on: loginItem.chosen() });
  ipcMain.handle("open-at-login:state", guard("open-at-login:state", state));
  ipcMain.handle("open-at-login:set", guard("open-at-login:set", (_event, on) => { loginItem.choose(on === true); changed(); return state(); }));
}
