// The MXAI online workbench shown in the app's "canvas workflow" tool slot.
//
// Single source of truth for the renderer (the iframe shell) and Electron main (the one
// embedded origin allowed to write the clipboard and go fullscreen). The workbench is the
// vendor's real hosted product loaded directly; MengBot never proxies it, wraps its
// scripts, or bridges its messages into the app.
export const MXAI_WORKBENCH_ORIGIN = "https://www.mxai.cn";
export const MXAI_WORKBENCH_URL = `${MXAI_WORKBENCH_ORIGIN}/home/`;
