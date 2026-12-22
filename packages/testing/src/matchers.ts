/**
 * Types of the jest-dom matchers (`toBeInTheDocument`, …) that `setup` turns on. They're added
 * to `@vitest/expect`, where `Assertion` lives: vitest only passes it on, and TypeScript loses
 * additions to a passed-on type depending on the order it reads the files in.
 */
import type { TestingLibraryMatchers } from "@testing-library/jest-dom/matchers";
import "@vitest/expect";

declare module "@vitest/expect" {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type, @typescript-eslint/no-explicit-any
  interface Assertion<T = any> extends TestingLibraryMatchers<unknown, T> {}
}
