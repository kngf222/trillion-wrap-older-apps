// Node module hooks: when local-poker's server/index.mjs imports node:http, ws or vite, it gets the stand-in beside
// this file instead. Nothing else is redirected, so the stand-ins and the runner use the real modules.
const standIns = {
  "node:http": new URL("./http.mjs", import.meta.url).href,
  ws: new URL("./ws.mjs", import.meta.url).href,
  vite: new URL("./vite.mjs", import.meta.url).href,
};

export async function resolve(specifier, context, nextResolve) {
  if (context.parentURL?.endsWith("/server/index.mjs") && Object.hasOwn(standIns, specifier)) {
    return { url: standIns[specifier], shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
