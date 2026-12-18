import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
const config = [...nextVitals, ...nextTs, { ignores: [".next/**", "out/**", "node_modules/**", "next-env.d.ts", "previews/**", "scripts/**", "playwright-report/**", "test-results/**", "coverage/**", "public/ocr/**"] }];
export default config;
