// The looks the cloud can wear (ADR 017). The classic one is part of the page;
// the others are fetched when someone picks them.

import { createClassic } from './classic'
import type { LookFactory } from './look'

export type LookName = 'light' | 'ball' | 'myzel' | 'mikroskop' | 'gewebe'

export const LOOKS: Record<LookName, () => Promise<LookFactory>> = {
  light: () => Promise.resolve((host) => createClassic(host, false)),
  ball: () => Promise.resolve((host) => createClassic(host, true)),
  myzel: () => import('./myzel').then((module) => module.create),
  mikroskop: () => import('./mikroskop').then((module) => module.create),
  gewebe: () => import('./gewebe').then((module) => module.create),
}

export const isLookName = (name: string | null): name is LookName => name !== null && name in LOOKS
