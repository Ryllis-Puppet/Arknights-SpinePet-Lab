import type { ModelKind } from "./types.js";

export interface CliOptions {
  command: string;
  characterName: string;
  skin?: string;
  modelType?: ModelKind;
  switchSequence?: string;
  stage3Fault?: string;
}

/** Installed applications always open the manager; CLI tools remain development-only. */
export function parseStartupOptions(args: string[], isPackaged: boolean): CliOptions {
  return parseCliOptions(isPackaged ? ["product"] : args);
}

export function parseCliOptions(args: string[]): CliOptions {
  let index = 0;
  const command = args[index] && !args[index]!.startsWith("--")
    ? args[index++]!
    : "desktop";
  const characterName = args[index] && !args[index]!.startsWith("--")
    ? args[index++]!
    : "阿米娅(医疗)";
  let skin: string | undefined;
  let modelType: ModelKind | undefined;
  let switchSequence: string | undefined;
  let stage3Fault: string | undefined;
  while (index < args.length) {
    const option = args[index++];
    const value = args[index++];
    if (!value || value.startsWith("--")) {
      throw new Error(`选项 ${option} 缺少值`);
    }
    if (option === "--skin") skin = value;
    else if (option === "--model" || option === "--model-type") modelType = value;
    else if (option === "--sequence") switchSequence = value;
    else if (option === "--stage3-fault") stage3Fault = value;
    else throw new Error(`未知选项 ${option}`);
  }
  return {
    command,
    characterName,
    ...(skin ? { skin } : {}),
    ...(modelType ? { modelType } : {}),
    ...(switchSequence ? { switchSequence } : {}),
    ...(stage3Fault ? { stage3Fault } : {}),
  };
}
