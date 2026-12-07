import nextJest from 'next/jest.js'

const createJestConfig = nextJest({ dir: './' })

export default createJestConfig({
  testEnvironment: 'jsdom',
  // src is a root too: Jest only finds files that no test imports (for coverage) inside its roots.
  roots: ['<rootDir>/tests', '<rootDir>/src'],
  // Tests live only in tests/.
  testMatch: ['<rootDir>/tests/**/*.test.[jt]s?(x)'],
  // Database tests go over the network to Neon, and a sleeping branch takes a moment to wake.
  testTimeout: 20_000,
  // NFR-28: coverage is measured over every file in src/lib, including ones no test imports,
  // so untested files count as 0% instead of being left out.
  collectCoverageFrom: ['src/lib/**/*.ts'],
  coverageReporters: ['text', 'text-summary', 'html'],
  coverageThreshold: {
    // A directory: the whole of src/lib together must reach 70% (npm run test:coverage fails below it).
    './src/lib/': { statements: 70, lines: 70 },
  },
})
