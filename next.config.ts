import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs";
import { assertSafeEnvironment, currentEnv } from "./env-guard.mjs";

// Staging nunca se construye ni arranca apuntando a producción (ver env-guard.mjs)
assertSafeEnvironment();

const nextConfig: NextConfig = {
  env: {
    // Se usa para el aviso "AMBIENTE DE PRUEBAS" (src/components/EnvBanner.tsx)
    NEXT_PUBLIC_APP_ENV: currentEnv(),
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
};

export default withSentryConfig(nextConfig, {
  org: "electronicdesign-services",
  project: "recargat-app",
  silent: !process.env.CI,
  widenClientFileUpload: true,
  hideSourceMaps: true,
  disableLogger: true,
  automaticVercelMonitors: false,
});
