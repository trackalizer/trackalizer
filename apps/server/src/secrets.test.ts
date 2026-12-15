import { describe, expect, it } from "vitest";
import { SecretBox } from "./secrets.ts";

const box = new SecretBox("an-invented-auth-secret-for-tests");
const b64 = (b: Buffer) => b.toString("base64");

describe("SecretBox", () => {
  it("decrypts what it encrypted", () => {
    expect(box.decrypt(box.encrypt("api-key-example"))).toBe("api-key-example");
    expect(box.decrypt(box.encrypt(""))).toBe("");
  });

  it("refuses shortened tags, other IV lengths, tampered data and another secret", () => {
    const [version, iv, tag, data] = box.encrypt("api-key-example").split(":") as [string, string, string, string];
    const full = Buffer.from(tag, "base64");
    for (const length of [12, 8, 4]) expect(box.decrypt([version, iv, b64(full.subarray(0, length)), data].join(":"))).toBeNull();
    expect(box.decrypt([version, b64(Buffer.alloc(16)), tag, data].join(":"))).toBeNull();
    const flipped = Buffer.from(data, "base64");
    flipped[0]! ^= 1;
    expect(box.decrypt([version, iv, tag, b64(flipped)].join(":"))).toBeNull();
    expect(new SecretBox("another-invented-secret").decrypt([version, iv, tag, data].join(":"))).toBeNull();
    expect(box.decrypt("garbage")).toBeNull();
  });
});
