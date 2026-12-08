/** A value proposed by an importer, with where it came from and how sure we are. Low confidence is highlighted in review. */
export interface Field<T> { value: T; confidence: number; source: string }
export const LOW_CONFIDENCE = 0.7;
export const f = <T>(value: T, confidence: number, source: string): Field<T> => ({ value, confidence, source });

export interface BlockDraft {
  kind: 'block';
  name?: Field<string>; manufacturer?: Field<string>; partNumber?: Field<string>;
  dimensionsMm?: Field<{ w: number; h: number }>;
  scale?: Field<number>; // mm per drawing unit
  dimensions: { label: string; mm: number; source: string }[];
  terminals: { key: string; name: string; x: number; y: number; confidence: number }[];
  texts: string[];
  warnings: string[];
}
export interface AssemblyDraft {
  kind: 'assembly';
  parts: { position: number; terminalNo?: number; pn: string; designation: string; qtyOnRail: 1; matchedBlock?: string }[];
  order: { pos: number; qty: number; pn: string; designation: string }[];
  bridges: { pn: string; designation: string; spans: [number, number] }[];
  warnings: string[];
}
export type ImportDraft = BlockDraft | AssemblyDraft;
