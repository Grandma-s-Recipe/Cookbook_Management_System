import nextJest from 'next/jest.js'

const createJestConfig = nextJest({ dir: './' })

export default createJestConfig({
  testEnvironment: 'jsdom',
  roots: ['<rootDir>/tests'],
  // Database tests go over the network to Neon, and a sleeping branch takes a moment to wake.
  testTimeout: 20_000,
})