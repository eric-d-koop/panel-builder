import type { BrowserContext } from '@playwright/test';
import { readFileSync } from 'node:fs';

const example = readFileSync('data/starter-project.json', 'utf8');
/** The app starts empty; most tests want the example panel already in the browser. */
export const seedExample = (context: BrowserContext) =>
  context.addInitScript((json) => { if (!localStorage.getItem('panel-builder-v1')) localStorage.setItem('panel-builder-v1', json); }, example);
