import "dotenv/config";
import { DateTime } from "luxon";

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing configuration: ${name}`);
  return value;
}

function integer(name, minimum, maximum) {
  const value = Number(required(name));

  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw new Error(`Invalid integer configuration: ${name}`);
  }

  return value;
}

function boolean(name) {
  const value = required(name);
  if (!["true", "false"].includes(value)) {
    throw new Error(`Invalid boolean configuration: ${name}`);
  }
  return value === "true";
}

function key(name) {
  const value = Buffer.from(required(name), "base64");
  if (value.length !== 32) {
    throw new Error(`${name} must contain 32 random bytes encoded as base64`);
  }
  return value;
}

function email(name) {
  const value = required(name);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    throw new Error(`Invalid email configuration: ${name}`);
  }
  return value;
}

const environment = required("NODE_ENV");
const production = environment === "production";
const mailProvider = process.env.MAIL_PROVIDER?.trim() || "smtp";
if (!["smtp", "mailtrap-sandbox"].includes(mailProvider)) {
  throw new Error("MAIL_PROVIDER must be smtp or mailtrap-sandbox");
}
const mailtrapInboxId = mailProvider === "mailtrap-sandbox" ? required("MAILTRAP_INBOX_ID") : "";
if (mailtrapInboxId && !/^\d+$/.test(mailtrapInboxId)) throw new Error("Invalid MAILTRAP_INBOX_ID");
const zone = required("CLINIC_TIME_ZONE");

if (!DateTime.now().setZone(zone).isValid) {
  throw new Error("CLINIC_TIME_ZONE must be a valid IANA time zone");
}

export const config = {
  environment,
  production,
  port: integer("PORT", 1, 65535),
  origin: required("FRONTEND_ORIGIN").replace(/\/$/, ""),
  proxyHops: integer("TRUST_PROXY_HOPS", 0, 10),

  db: {
    host: required("DB_HOST"),
    port: integer("DB_PORT", 1, 65535),
    database: required("DB_NAME"),
    user: required("DB_USER"),
    password: required("DB_PASSWORD"),
    connectionLimit: integer("DB_POOL_SIZE", 1, 100),
    tls: boolean("DB_TLS"),
    caFile: process.env.DB_CA_FILE?.trim() || "",
    ca: process.env.DB_CA_PEM?.trim() || ""
  },

  dataKey: key("DATA_ENCRYPTION_KEY"),
  hmacKey: key("HMAC_KEY"),

  enabled: boolean("BOOKING_ENABLED"),
  fixtures: boolean("DEV_FIXTURES"),
  practiceVerified: boolean("PRACTICE_CONFIG_VERIFIED"),
  identityApproved: boolean("MINIMUM_IDENTITY_FIELDS_APPROVED"),
  zone,
  leadMinutes: integer("MIN_LEAD_MINUTES", 0, 525600),
  horizonDays: integer("BOOKING_HORIZON_DAYS", 1, 365),
  capacity: integer("SLOT_CAPACITY", 1, 1),
  support: required("PUBLIC_SUPPORT_CONTACT"),

  rateLimit: integer("BOOKING_RATE_LIMIT", 1, 1000),
  rateWindowSeconds: integer("BOOKING_RATE_WINDOW_SECONDS", 10, 86400),

  captchaSecret: required("RECAPTCHA_SECRET"),
  captchaHosts: required("RECAPTCHA_ALLOWED_HOSTS")
    .split(",").map((host) => host.trim().toLowerCase()).filter(Boolean),

  mailProvider,
  smtpUrl: mailProvider === "smtp" ? required("SMTP_URL") : "",
  mailtrapToken: mailProvider === "mailtrap-sandbox" ? required("MAILTRAP_API_TOKEN") : "",
  mailtrapInboxId,
  emailFrom: email("EMAIL_FROM"),
  adminEmail: email("ADMIN_NOTIFICATION_EMAIL"),
  messageDomain: required("MESSAGE_ID_DOMAIN"),
  emailAttempts: integer("EMAIL_MAX_ATTEMPTS", 1, 20),

  oidcIssuer: process.env.OIDC_ISSUER?.trim() || "",
  oidcAudience: process.env.OIDC_AUDIENCE?.trim() || "",
  oidcJwks: process.env.OIDC_JWKS_URL?.trim() || ""
};

if (!/^[a-z0-9.-]+$/i.test(config.messageDomain)) {
  throw new Error("Invalid MESSAGE_ID_DOMAIN");
}

const oidcValues = [
  config.oidcIssuer,
  config.oidcAudience,
  config.oidcJwks
];

if (oidcValues.some(Boolean) && !oidcValues.every(Boolean)) {
  throw new Error("Configure all OIDC variables together");
}

if (config.oidcJwks && new URL(config.oidcJwks).protocol !== "https:") {
  throw new Error("OIDC_JWKS_URL must use HTTPS");
}

if (production) {
  const invalid = [
    [config.fixtures, "DEV_FIXTURES must be false"],
    [!config.practiceVerified, "PRACTICE_CONFIG_VERIFIED must confirm verified practice settings"],
    [!config.identityApproved, "MINIMUM_IDENTITY_FIELDS_APPROVED must confirm approved identity fields"],
    [!config.db.tls, "DB_TLS must be true"],
    [!config.origin.startsWith("https:"), "FRONTEND_ORIGIN must use HTTPS"],
    [config.support.includes("[PLACEHOLDER:"), "PUBLIC_SUPPORT_CONTACT contains placeholder content"],
    [config.emailFrom.endsWith(".test"), "EMAIL_FROM must not use a .test domain"],
    [config.adminEmail.endsWith(".test"), "ADMIN_NOTIFICATION_EMAIL must not use a .test domain"],
    [config.captchaHosts.some(host => ["localhost", "127.0.0.1"].includes(host)), "RECAPTCHA_ALLOWED_HOSTS must not contain localhost or 127.0.0.1"]
  ].filter(([failed])=>failed).map(([,message])=>message);
  if (invalid.length) {
    throw new Error("Production configuration invalid: " + invalid.join("; "));
  }
}
