import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { buildCeacPages } from "@/lib/ds160/ceac-pages";
import { PDF_VERIFICATION_HEADER, buildDs160VerificationPdf } from "@/lib/ds160/pdf";
import { completeDs160Answers } from "../../helpers/complete-ds160";

function decodePdfHex(text: string): string {
  return text.replace(/<([0-9A-Fa-f]+)>/g, (_match, hex: string) => {
    try {
      return Buffer.from(hex, "hex").toString("latin1");
    } catch {
      return hex;
    }
  });
}

function extractPdfText(bytes: Buffer): string {
  const raw = bytes.toString("latin1");
  const chunks = [raw];
  const streamPattern = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;
  while ((match = streamPattern.exec(raw))) {
    try {
      chunks.push(inflateSync(Buffer.from(match[1] ?? "", "latin1")).toString("latin1"));
    } catch {
      chunks.push(match[1] ?? "");
    }
  }
  return decodePdfHex(chunks.join("\n"));
}

describe("DS-160 verification PDF", () => {
  it("builds a real PDF that mirrors CEAC pages and the honest preparer disclosure", async () => {
    const pages = buildCeacPages(completeDs160Answers({ surnames: "ERIKSSON", givenNames: "ANNA MARIA" }));
    const bytes = await buildDs160VerificationPdf({ pages });
    const binary = Buffer.from(bytes);
    const text = extractPdfText(binary);

    expect(binary.subarray(0, 5).toString("utf8")).toBe("%PDF-");
    expect(text).toContain("PERSONAL INFORMATION 1");
    expect(text).toContain("TRAVEL INFORMATION");
    expect(text).toContain("SIGN AND SUBMIT");
    expect(text).toContain("YES");
    expect(text).toContain("VISTOLY");
    expect(text).toContain("ERIKSSON");
    expect(PDF_VERIFICATION_HEADER).toContain("no es el formulario oficial");
    expect(PDF_VERIFICATION_HEADER).toContain("ni garantiza aprobación");
  });
});
