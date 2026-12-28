export const LOADTEST = {
  appUrl: process.env.LOADTEST_APP_URL || "http://127.0.0.1:3100",
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL || "http://127.0.0.1:54321",
  anonKey:
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiIsImlzcyI6InN1cGFiYXNlIn0.ZPEc1vb6klC7EB8l6jzQRZgdjKEP_UP-7Zqh6tEy-L8",
  serviceKey:
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIiwiaXNzIjoic3VwYWJhc2UifQ.LZKntFZKwKPv8WO7THwlEktJrB6lUISiiuzAehh-89s",
  cronSecret: process.env.CRON_SECRET || "loadtest-cron-secret",
  jwtSecret: process.env.LOADTEST_JWT_SECRET || "vistoly-loadtest-jwt-secret-please-change-32b",
  vaultMasterKey: process.env.VAULT_MASTER_KEY_ENV || "9qLwBnG5/+k3AtQzNripEDsBJ9LiLQinbjhNm0iOXyY=",
  userCount: Number(process.env.LOADTEST_USERS || 5000),
  radarCount: Number(process.env.LOADTEST_RADARS || 5000),
};
