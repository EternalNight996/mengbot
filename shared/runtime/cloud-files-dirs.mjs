// Names of the per-user folders Files (Sync with My Cloud) keeps under userData. Shared by cloudTarget() in
// electron/cloud-account.mjs and the desktop factory reset, which must erase exactly the folders Files opens.
export const CLOUD_SYNC_STATE_DIRS = Object.freeze({
  production: "cloud-sync",
  staging: "cloud-sync-staging",
});
