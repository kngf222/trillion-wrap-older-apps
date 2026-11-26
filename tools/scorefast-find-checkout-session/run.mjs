// Reads {"session_id": "cs_..."} on stdin, calls app_scorefast's findCheckoutSession and prints a short JSON answer.
// stripe.ts is copied unchanged from app_scorefast/libs/stripe.ts. It reads STRIPE_SECRET_KEY from the environment.
// findCheckoutSession catches every error, prints it with console.error and returns null,
// so this script keeps only the error's type, code and status (never its message) to say why it was null.
//
// Network: a Trillion run reaches the internet only through the engine's loopback proxy, named in HTTPS_PROXY with
// NODE_USE_ENV_PROXY=1. stripe-node 13's default client makes its own https.Agent, which ignores those settings, so it
// connects directly and the sandbox refuses it (StripeConnectionError, measured Nov 26 2026). Before the app's code
// runs, its default client is made stripe-node's own fetch client, and Node's fetch follows the proxy settings.
// stripe.ts is not changed; outside Trillion (no proxy settings) the fetch client connects directly.
// Imported, not required: stripe.ts imports "stripe", which loads stripe's ESM build, a separate copy from its CJS build.
const { default: Stripe } = await import("stripe");
// Every Stripe instance shares one platform object; a throwaway instance (it sends nothing) reaches its class.
const platform = Object.getPrototypeOf(new Stripe("unused")._platformFunctions);
platform.createDefaultHttpClient = () => Stripe.createFetchHttpClient();
const { findCheckoutSession } = await import("./stripe.ts");

let raw = "";
for await (const chunk of process.stdin) raw += chunk;
const input = raw.trim() ? JSON.parse(raw) : {};

let lastError = null;
console.error = (e) => {
  lastError = e && typeof e === "object" ? { type: e.type ?? null, code: e.code ?? null, status: e.statusCode ?? null } : { text: String(e).slice(0, 80) };
};

const session = await findCheckoutSession(String(input.session_id ?? ""));
const answer = session
  ? {
      found: true,
      id: session.id,
      livemode: session.livemode,
      mode: session.mode,
      status: session.status,
      payment_status: session.payment_status,
      amount_total: session.amount_total,
      currency: session.currency,
      line_items: session.line_items?.data?.length ?? 0,
    }
  : { found: false, error: lastError };
process.stdout.write(JSON.stringify(answer) + "\n");
