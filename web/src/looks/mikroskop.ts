// Placeholder until the look is built: draws the classic lights.
import { createClassic } from './classic'
import type { LookFactory } from './look'

export const create: LookFactory = (host) => createClassic(host, false)
