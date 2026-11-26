// Reads {"session_id": "cs_..."} on stdin, calls app_scorefast's findCheckoutSession and prints a short JSON answer.
// stripe.ts is copied unchanged from app_scorefast/libs/stripe.ts. It reads STRIPE_SECRET_KEY from the environment.
// findCheckoutSession catches every error, prints it with console.error and returns null,
// so this script keeps only the error's type, code and status (never its message) to say why it was null.
import { findCheckoutSession } from "./stripe.ts";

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
