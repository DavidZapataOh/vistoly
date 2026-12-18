import type { ScanQuestion } from "./types";

export interface VisaSchemaV2 {
  visa: "us-b1b2" | string;
  version: string;
  originPacks: string[];
  questions: ScanQuestion[];
}
