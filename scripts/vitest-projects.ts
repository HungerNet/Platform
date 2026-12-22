/**
 * How every workspace runs its tests: `tests/*.test.ts` in plain Node (Workers, helpers),
 * `tests/*.test.tsx` in a pretend browser (components). See docs/testing.md.
 */
export const testProjects = [
  { test: { name: "unit", environment: "node", include: ["tests/**/*.test.ts"] } },
  {
    test: {
      name: "components",
      environment: "jsdom",
      include: ["tests/**/*.test.tsx"],
      setupFiles: ["@hungernet/testing/setup"],
      // More than one `findBy…` may wait (packages/testing/src/setup.ts).
      testTimeout: 20_000,
    },
  },
];
