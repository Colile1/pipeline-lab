// Loads the site's classic scripts so Node can call their functions.
import fs from "node:fs";
import vm from "node:vm";

const JS = new URL("../../frontend/static/js/", import.meta.url);

export function load(...names) {
  const context = vm.createContext({ console, URL, URLSearchParams, TextDecoder, Blob, DecompressionStream, Intl });
  names.forEach((name) => vm.runInContext(fs.readFileSync(new URL(name, JS), "utf8"), context, { filename: name }));
  return context;
}

/** Values made inside the vm have other prototypes; compare them as plain data. */
export const plain = (value) => JSON.parse(JSON.stringify(value));
