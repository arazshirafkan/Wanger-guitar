import { mergeConfig } from 'vitest/config'
import base from './vitest.config'

// `npm run measure` rewrites docs/testing/MEASUREMENTS.md. Kept out of `npm test`: timings depend on the machine.
const c = mergeConfig(base, { test: { testTimeout: 300_000, fileParallelism: false } })
c.test!.include = ['tests/measure/**/*.measure.ts']
export default c
