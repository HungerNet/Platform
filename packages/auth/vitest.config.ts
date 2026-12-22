import { defineConfig } from "vitest/config";
import { testProjects } from "../../scripts/vitest-projects";

export default defineConfig({ test: { projects: testProjects } });
