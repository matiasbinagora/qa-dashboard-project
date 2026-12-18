import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { sha } from "../../agents/contracts";
import { snapshot } from "../../agents/repository";
import { digest } from "./protocol";

async function main() {
  const revision = sha.parse(process.argv[2]);
  process.chdir(resolve(__dirname, "../.."));
  const files = await snapshot(revision);
  const body = JSON.stringify({ revision, files });
  if (!Object.keys(files).length || Buffer.byteLength(body) > 1024 * 1024)
    throw Error("Expected a nonempty Daymark snapshot up to 1 MiB");
  mkdirSync("infra/snapshots", { recursive: true });
  const name = "infra/snapshots/" + revision + ".json";
  writeFileSync(name, body, { mode: 0o600 });
  console.log(name, digest(body));
}
void main();
