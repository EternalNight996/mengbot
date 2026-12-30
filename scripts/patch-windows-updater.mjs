// electron-updater launches its Windows helpers with console windows visible when the desktop app has no console:
// BaseUpdater's shell:true spawn calls cmd.exe without windowsHide, and the Authenticode check pipes PowerShell through
// the same shell. MengBot's installer is unsigned today so the verifier is skipped, but signing later must not bring
// back a flashing cmd.exe while an update is downloaded. Exact, single-site replacements fail closed on upstream drift.
const REPLACEMENTS = [
  [
    "BaseUpdater.spawnSyncLog options",
    [
      '          encoding: "utf-8",',
      '          shell: true',
      '        });',
    ].join("\n"),
    [
      '          encoding: "utf-8",',
      '          shell: true,',
      '          windowsHide: true',
      '        });',
    ].join("\n"),
  ],
  [
    "BaseUpdater.spawnLog options",
    'const params = { stdio, env, detached: true };',
    'const params = { stdio, env, detached: true, windowsHide: true };',
  ],
  [
    "Windows Authenticode PowerShell runner",
    [
      '      const options = {',
      '        shell: true,',
      '        timeout',
      '      };',
    ].join("\n"),
    [
      '      const options = {',
      '        shell: true,',
      '        // cmd.exe is the shell on Windows; hide both it and powershell.exe for background update verification.',
      '        windowsHide: true,',
      '        timeout',
      '      };',
    ].join("\n"),
  ],
];

/**
 * Throws when an upstream spawn site moved: an unpatched bundle would show a console window again.
 */
export function patchWindowsUpdater(source) {
  let patched = source;
  for (const [label, before, after] of REPLACEMENTS) {
    const count = patched.split(before).length - 1;
    if (count !== 1) {
      throw new Error(
        `Expected exactly 1 Windows updater "${label}" site to patch, found ${count}. ` +
          "electron-updater changed shape — re-read scripts/patch-windows-updater.mjs before releasing.",
      );
    }
    patched = patched.replace(before, after);
  }
  return patched;
}
