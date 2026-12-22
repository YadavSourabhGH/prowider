import fs from "node:fs";

// Loads .env.local for the local scripts (Next.js loads it by itself).
export function loadEnvLocal() {
  const file = "/workspace/prowider/.env.local";
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
  }
}
