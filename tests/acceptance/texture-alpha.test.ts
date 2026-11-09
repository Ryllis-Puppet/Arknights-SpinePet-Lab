import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { expect, it } from "vitest";

it("renders known premultiplied PNG colors without darkening before or after atlas resizing",async()=>{
  const result=await promisify(execFile)(process.execPath,["scripts/verify-texture-alpha.mjs"],{
    cwd:process.cwd(),timeout:60_000,windowsHide:true,
  });
  expect(result.stdout).toContain("6 GPU pixel checks passed");
},65_000);
