import { mergeConfig } from 'vitest/config'
import base from './vitest.config'

// `npm run measure:real` needs recordings that are downloaded separately; see tests/real/prepare.py.
const c = mergeConfig(base, { test: { testTimeout: 600_000 } })
c.test!.include = ['tests/real/**/*.measure.ts']
export default c
