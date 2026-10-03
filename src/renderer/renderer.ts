import { Application, Assets } from "pixi.js";
import { Spine } from "@pixi-spine/all-3.8";
import "./style.css";

interface Manifest {
  characterName: string;
  skeleton: string;
  atlas: string;
  spineVersion: string | null;
}

const query = new URLSearchParams(location.search);
const manifestPath = query.get("manifest");
const mode = query.get("mode") ?? "debug";
const logElement = document.querySelector<HTMLPreElement>("#log")!;

function log(message: string): void {
  logElement.textContent += `${message}\n`;
  console.log(message);
}

async function boot(): Promise<void> {
  if (!manifestPath) throw new Error("Missing manifest path");
  const manifestUrl = new URL(`file:///${manifestPath.replace(/\\/g, "/")}`).href;
  const manifest = (await (await fetch(manifestUrl)).json()) as Manifest;
  const base = new URL("./", manifestUrl);
  const skeletonUrl = new URL(manifest.skeleton, base).href;
  const atlasUrl = new URL(manifest.atlas, base).href;

  const app = new Application({
    resizeTo: window,
    backgroundAlpha: mode === "debug" ? 1 : 0,
    backgroundColor: 0x15181d,
    antialias: true,
    resolution: Math.min(devicePixelRatio, 2),
    autoDensity: true,
  });
  document.querySelector("#stage")!.append(app.view as HTMLCanvasElement);

  Assets.add({
    alias: "pet-skeleton",
    src: skeletonUrl,
    data: { spineAtlasFile: atlasUrl },
  });
  const asset = (await Assets.load("pet-skeleton")) as { spineData: ConstructorParameters<typeof Spine>[0] };
  const pet = new Spine(asset.spineData);
  pet.scale.set(1);
  pet.x = app.screen.width / 2;
  pet.y = app.screen.height * 0.84;
  const bounds = pet.getLocalBounds();
  const scale = Math.min((app.screen.width * 0.82) / bounds.width, (app.screen.height * 0.78) / bounds.height);
  pet.scale.set(scale);
  app.stage.addChild(pet);

  const names = pet.spineData.animations.map((animation) => animation.name);
  if (!names.length) throw new Error("Skeleton contains no animations");
  const preferred = ["Relax", "Idle", "Default"].find((name) => names.includes(name)) ?? names[0]!;
  pet.state.setAnimation(0, preferred, true);

  const modelName = document.querySelector<HTMLElement>("#model-name")!;
  const select = document.querySelector<HTMLSelectElement>("#animations")!;
  const play = document.querySelector<HTMLButtonElement>("#play")!;
  modelName.textContent = `${manifest.characterName} · Spine ${manifest.spineVersion ?? "?"}`;
  for (const name of names) select.add(new Option(name, name, name === preferred, name === preferred));
  play.addEventListener("click", () => pet.state.setAnimation(0, select.value, true));
  pet.eventMode = "static";
  pet.cursor = "pointer";
  pet.on("pointertap", () => {
    const interaction = ["Interact", "Touch", "Special"].find((name) => names.includes(name));
    if (!interaction) return;
    pet.state.setAnimation(0, interaction, false);
    pet.state.addAnimation(0, preferred, true, 0);
  });
  document.querySelector<HTMLElement>("#debug")!.hidden = mode !== "debug";
  log(`Loaded ${names.length} animations: ${names.join(", ")}`);
}

boot().catch((error) => {
  log(error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error));
  document.body.classList.add("failed");
});

