import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { ProjectSchema, validate, alignEps, type Project } from '../src/index';
const P = (): Project => { const p = ProjectSchema.parse(JSON.parse(readFileSync('data/reference-project.json', 'utf8'))); alignEps(p); return p; };
const add = (p: Project, a: string, b: string) => { p.wires.push({ id: 'x' + p.wires.length, a, b, color: 'Red' }); return p; };
const rules = (p: Project) => validate(p).map((i) => i.rule);

describe('validation', () => {
  it('reference project is clean', () => expect(validate(P())).toEqual([]));
  it('flags +24V into LOCK 12V relay', () => expect(rules(add(P(), 'pwr:k1', 'hub1:t4'))).toContain('external-voltage-into-powered-output'));
  it('flags feed into NO', () => expect(rules(add(P(), 'pwr:k1', 'hub1:t0'))).toContain('relay-feed-on-no'));
  it('does not flag feed on COM', () => expect(rules(add(P(), 'pwr:k3', 'hub1:t7'))).not.toContain('relay-feed-on-no'));
  it('flags switching the negative leg', () => expect(rules(add(P(), 'pwr:k4', 'hub1:t2'))).toContain('switching-negative-leg'));
  it('flags >2 conductors on a terminal', () => { const p = add(P(), 'pwr:k5', 'door2:d1'); expect(rules(p)).toContain('terminal-capacity'); });
  it('flags unwired AC and door without reader', () => {
    const p = P(); p.wires = p.wires.filter((w) => w.id !== 'w22' && w.id !== 'w24');
    const r = rules(p); expect(r).toContain('ups-ac-unwired'); expect(r).toContain('door-without-reader');
  });
  it('default 0.25 A per door: reference is within the 2 A fuses and 5 A UPS', () => expect(rules(P())).not.toContain('fuse-overload'));
  it('flags a fuse overloaded by an edited door load', () => {
    const p = P(); p.eps.find((e) => e.id === 'door1')!.loadAmps = 2.5; const r = validate(p);
    expect(r.map((i) => i.rule)).toContain('fuse-overload'); expect(r.find((i) => i.rule === 'fuse-overload')!.message).toMatch(/F1 feeds 2\.50 A/);
  });
  it('flags total load above the UPS output', () => {
    const p = P(); p.eps.forEach((e) => { if (e.type === 'door') e.loadAmps = 3; }); expect(rules(p)).toContain('ups-overload');
  });
  it('flags a door load above the hub relay rating when wired straight to the relay', () => {
    const p = add(P(), 'door1:d2', 'hub1:t1'); p.eps.find((e) => e.id === 'door1')!.loadAmps = 1.5; expect(rules(p)).toContain('relay-overload');
  });
});
