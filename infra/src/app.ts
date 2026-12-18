import { rmSync } from "node:fs";
import { App } from "aws-cdk-lib";
import { stage } from "./assets";
import { Pilot } from "./stack";

const app = new App({ autoSynth: false });
const assets = stage();
try {
  new Pilot(app, assets);
  app.synth();
} finally {
  rmSync(assets.dir, { recursive: true, force: true });
}
