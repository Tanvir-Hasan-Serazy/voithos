import { describe, expect, it } from "vitest";
import { createGreeting } from "../../src/output/greeting.js";

describe("createGreeting", () => {
  it("selects morning before noon", () => {
    expect(createGreeting(new Date(2026, 0, 1, 11))).toBe(
      "Hello sir, Good morning. What should we do today?",
    );
  });

  it("selects afternoon at noon", () => {
    expect(createGreeting(new Date(2026, 0, 1, 12))).toBe(
      "Hello sir, Good afternoon. What should we do today?",
    );
  });

  it("selects evening after the afternoon", () => {
    expect(createGreeting(new Date(2026, 0, 1, 17))).toBe(
      "Hello sir, Good evening. What should we do today?",
    );
  });

  it("uses evening overnight", () => {
    expect(createGreeting(new Date(2026, 0, 1, 3))).toBe(
      "Hello sir, Good evening. What should we do today?",
    );
  });
});
