import { z } from 'zod';
import { PowerSchema } from './power';

export const WireSchema = z.object({
  id: z.string(),
  a: z.string(),
  b: z.string(),
  color: z.string(),
  labelA: z.string().optional(),
  labelB: z.string().optional(),
});
export type Wire = z.infer<typeof WireSchema>;

export const EndpointSchema = z.object({
  id: z.string(),
  type: z.enum(['door', 'net', 'outlet']),
  name: z.string(),
  x: z.number(),
  y: z.number(),
  v2: z.boolean().optional(),
  /** Door needs continuous power (default yes). When false it has no Power + / Power − terminals. */
  continuous: z.boolean().optional(),
  /** Trigger input needs +24 V from the panel (default yes). When false it is a dry pair wired to the hub's LOCK NO / COM. */
  triggerPower: z.boolean().optional(),
  /** The Door Hub added with this door. */
  hub: z.string().optional(),
  /** Door load in amps (strike/maglock). Defaults to DEFAULT_DOOR_AMPS when absent. */
  loadAmps: z.number().min(0).optional(),
});
export type Endpoint = z.infer<typeof EndpointSchema>;

export const ProjectSchema = z.object({
  v: z.literal(1),
  pos: z.record(z.number()),
  eps: z.array(EndpointSchema),
  labels: z.record(z.string()).default({}),
  wires: z.array(WireSchema),
  n: z.number().default(1),
  tidy: z.boolean().optional(),
  /** Enclosure size in inches. Absent = 42. */
  size: z.enum(['28', '42']).optional(),
  /** Absent = the standard reference assembly. */
  power: PowerSchema.optional(),
  _about: z.string().optional(),
});
export type Project = z.infer<typeof ProjectSchema>;

export const TerminalDefSchema = z.object({
  key: z.string(),
  name: z.string(),
  group: z.string().optional(),
  x: z.number(),
  y: z.number(),
  role: z.string().optional(),
});
export const BlockSchema = z.object({
  id: z.string(),
  name: z.string(),
  manufacturer: z.string().optional(),
  partNumber: z.string().optional(),
  category: z.string(),
  dimensionsMm: z.object({ w: z.number(), h: z.number(), d: z.number().optional() }).optional(),
  mount: z.object({ type: z.string(), railAxis: z.string().optional(), railCenterX: z.number().optional() }).optional(),
  ratings: z.record(z.string()).optional(),
  terminals: z.array(TerminalDefSchema).default([]),
  lengthAlongRailMm: z.number().optional(),
  notes: z.string().optional(),
}).passthrough();
export type Block = z.infer<typeof BlockSchema>;

export interface Term {
  id: string; dev: string; devName: string; key: string; name: string; x: number; y: number;
}
export type TermMap = Record<string, Term>;
