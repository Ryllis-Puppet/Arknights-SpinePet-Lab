function readVarint(data: Uint8Array, state: { offset: number }): number {
  let value = 0;
  for (let shift = 0; shift < 35; shift += 7) {
    if (state.offset >= data.length) throw new Error("Spine binary header truncated");
    const byte = data[state.offset++]!;
    value |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) return value >>> 0;
  }
  throw new Error("Invalid Spine binary varint");
}

function readString(data: Uint8Array, state: { offset: number }): string | null {
  const lengthPlusOne = readVarint(data, state);
  if (lengthPlusOne === 0) return null;
  if (lengthPlusOne === 1) return "";
  const length = lengthPlusOne - 1;
  const end = state.offset + length;
  if (end > data.length) throw new Error("Spine binary string truncated");
  const value = new TextDecoder().decode(data.subarray(state.offset, end));
  state.offset = end;
  return value;
}

export function readSpineVersion(data: Uint8Array): string | null {
  if (data[0] === 0x7b) {
    try {
      const json = JSON.parse(new TextDecoder().decode(data)) as {
        skeleton?: { spine?: string };
      };
      return json.skeleton?.spine ?? null;
    } catch {
      return null;
    }
  }
  try {
    const state = { offset: 0 };
    readString(data, state); // hash
    return readString(data, state);
  } catch {
    return null;
  }
}

