import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    testTimeout: 45_000,
<<<<<<< HEAD
    // Integration suites build the whole app (DB + repos + routes) in
    // `beforeAll`. Under a parallel `pnpm test` the CPU is shared with the
    // 30s evaluation suite, so the default 10s hook budget is too tight.
    hookTimeout: 30_000,
=======
>>>>>>> 56c5d7aa7a5de755449bbd8fa4f79b08c374288d
  },
});
