// Reads {"score": number} on stdin and prints the grasshop-app comprehension level as JSON.
// comprehension.ts is copied unchanged from grasshop-app/lib/utils/comprehension.ts.
import { getComprehensionLevel } from "./comprehension.ts";

let raw = "";
for await (const chunk of process.stdin) raw += chunk;
const input = raw.trim() ? JSON.parse(raw) : {};
const score = Number(input.score);
process.stdout.write(JSON.stringify({ score, level: getComprehensionLevel(score) }) + "\n");
