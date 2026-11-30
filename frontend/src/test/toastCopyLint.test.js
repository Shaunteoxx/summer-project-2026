// The lint rule that holds toast.error to design/COPY_CONVENTIONS.md, run over
// samples through the project's own ESLint config.
import { describe, expect, it } from "vitest";
import { ESLint } from "eslint";
import path from "node:path";

const eslint = new ESLint({ cwd: path.resolve(import.meta.dirname, "../..") });

/** How many times the copy rule fires on one line of source. */
const flags = async (code) => {
  const [result] = await eslint.lintText(`export const f = (toast, err, name) => ${code};\n`, {
    filePath: "src/sample.js",
  });
  return result.messages.filter((m) => m.message.includes("COPY_CONVENTIONS")).length;
};

describe("error toasts end “Please try again.”", () => {
  it.each([
    ["a string without the line", `toast.error("Couldn't save.")`],
    ["the wrong retry line", `toast.error("Couldn't save. Try again.")`],
    ["the line before the end", `toast.error("Please try again. Couldn't save.")`],
    ["a template without it", "toast.error(`Couldn't save ${name}.`)"],
    ["a template ending in a value", "toast.error(`Please try again. ${name}`)"],
    ["a fallback without it", `toast.error(err?.message || "Couldn't save.")`],
    ["a nullish fallback without it", `toast.error(err?.message ?? "Couldn't save.")`],
    ["a template fallback without it", "toast.error(err?.message || `Couldn't save ${name}.`)"],
  ])("flags %s", async (_, code) => {
    expect(await flags(code)).toBe(1);
  });

  it.each([
    ["a string with it", `toast.error("Couldn't save. Please try again.")`],
    ["a template with it", "toast.error(`Couldn't save ${name}. Please try again.`)"],
    ["a variable", `toast.error(name)`],
    ["a server message over a good fallback", `toast.error(err?.message || "Couldn't save. Please try again.")`],
    ["other kinds of toast", `[toast.info("Removed"), toast.success("Saved")]`],
    ["inline form errors", `toast.setError("Couldn't save.")`],
  ])("passes %s", async (_, code) => {
    expect(await flags(code)).toBe(0);
  });
});
