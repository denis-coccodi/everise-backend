import {z} from 'zod';
import {Feature} from './config-model';

// The features that can be switched on and off per deployment while they
// are being built (trunk-based development: unfinished work merges to main
// switched off in production). Remove a name once its feature ships. None
// today.
const FEATURES = [] as const;

const envVarsSchema = z.object({
  BASE_URL: z.url(),
  // Comma-separated addresses the site had before BASE_URL. Pictures and
  // uploads saved under them are still the site's own (src/site-urls.ts).
  LEGACY_BASE_URLS: z.string().default(''),
  CORS_ORIGINS: z.string().min(1),
  COOKIE_SAME_SITE: z.enum(['strict', 'lax', 'none']).default('none'),
  JWT_SECRET_KEY: z.string().min(1),
  JWT_ISSUER: z.url(),
  JWT_SECONDS_TO_EXPIRATION: z.coerce.number().int(),
  // Allows POST /api/duties/refresh; when unset, refreshing is disabled.
  DUTIES_REFRESH_KEY: z.string().optional(),
  // Comma-separated emails of the admins. A secret, so the addresses stay
  // out of the repository; without it nobody is an admin.
  ADMIN_EMAILS: z.string().default(''),
  // Keeps the Cloudflare Access policy of staging testers in step with the
  // staging-tester role. Set on one backend only (production): each
  // backend would otherwise write its own testers into the same policy.
  CF_ACCESS_API_TOKEN: z.string().optional(),
  CF_ACCOUNT_ID: z.string().optional(),
  CF_ACCESS_POLICY_ID: z.string().optional(),
  // The setting's earlier name, still read when CF_ACCESS_POLICY_ID isn't set.
  CF_ACCESS_GROUP_ID: z.string().optional(),
  // Sign-in with Google and Discord: each needs its app's id and secret
  // (Google Cloud console, Discord Developer Portal); without them, that
  // button isn't shown.
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  DISCORD_CLIENT_ID: z.string().optional(),
  DISCORD_CLIENT_SECRET: z.string().optional(),
  // Announces new posts in a Discord channel (the channel's webhook
  // address, a secret); without it nothing is announced.
  DISCORD_WEBHOOK_URL: z.union([z.url(), z.literal('')]).optional(),
  // The Discord server whose widget the home page shows.
  DISCORD_GUILD_ID: z.string().optional(),
  // The Everise app's bot (a secret), which reads the channels the site
  // relays; without it nothing is read. The channels: the weekly one
  // (Fashion Report, Island Sanctuary) and the hunt trains, whose hunt
  // groups' servers are listed with their data centres
  // ("<server id>:<data centre>,…").
  DISCORD_BOT_TOKEN: z.string().optional(),
  DISCORD_WEEKLY_CHANNEL_ID: z.string().optional(),
  DISCORD_HUNTS_CHANNEL_ID: z.string().optional(),
  DISCORD_HUNT_SOURCES: z.string().default(''),
  // The GIF search in posts and comments (GIPHY's API key); without it the
  // search isn't offered.
  GIPHY_API_KEY: z.string().optional(),
  // The fight planner's FFLogs API client (made on fflogs.com/api/clients,
  // both secrets); without them the planner isn't offered.
  FFLOGS_CLIENT_ID: z.string().optional(),
  FFLOGS_CLIENT_SECRET: z.string().optional(),
  // Signs the fight planner's calls to GitHub's API in (github-fetch.ts).
  GITHUB_TOKEN: z.string().optional(),
  // Email confirmation at sign-up and on a new address: Resend's API key
  // (a secret) and the sender, on a domain verified at Resend. Without the
  // key, emails aren't confirmed.
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().min(1).default('Everise <noreply@everise.dev>'),
  // The bot check on sign-up, sign-in and resending a confirmation link
  // (Cloudflare Turnstile's secret key). Without it, nothing is checked.
  TURNSTILE_SECRET_KEY: z.string().optional(),
  // The MB everyone's uploads may keep in R2 together. The account's free
  // 10 GB are shared by staging and production, so the two settings together
  // must stay under them.
  UPLOAD_STORAGE_MB: z.coerce.number().int().min(0).default(1024),
  // The Workers AI Neurons the Waking Sands may spend a day. The account's
  // free 10,000 are shared by staging and production, so the two settings
  // together must stay under them. 0 (the default) keeps the chat closed.
  WAKING_SANDS_DAILY_NEURONS: z.coerce.number().int().min(0).default(0),
  // Comma-separated features switched on (FEATURES above): staging lists
  // the ones being built, production only those released.
  FEATURES: z
    .string()
    .default('')
    .transform(names =>
      names
        .split(',')
        .map(name => name.trim())
        .filter(Boolean),
    )
    .pipe(z.array(z.enum(FEATURES))),
  // Checks every response against its route's schema (src/api), failing
  // with a 500 when they differ. On in the tests, off when deployed.
  CHECK_API_RESPONSES: z.stringbool().default(false),
});

const parsed = envVarsSchema.safeParse(process.env);
if (!parsed.success) {
  throw new Error(`Invalid settings:
${z.prettifyError(parsed.error)}`);
}
const envVars = parsed.data;

const config = {
  baseUrl: envVars.BASE_URL,
  legacyBaseUrls: envVars.LEGACY_BASE_URLS.split(',')
    .map(url => url.trim().replace(/\/+$/, ''))
    .filter(Boolean),
  corsOrigins: envVars.CORS_ORIGINS.split(','),
  cookieSameSite: envVars.COOKIE_SAME_SITE,
  jwt: {
    secretKey: envVars.JWT_SECRET_KEY,
    issuer: envVars.JWT_ISSUER,
    secondsToExpiration: envVars.JWT_SECONDS_TO_EXPIRATION,
  },
  dutiesRefreshKey: envVars.DUTIES_REFRESH_KEY,
  adminEmails: envVars.ADMIN_EMAILS.split(',')
    .map(email => email.trim().toLowerCase())
    .filter(Boolean),
  socialLogin: {
    google: {
      clientId: envVars.GOOGLE_CLIENT_ID,
      clientSecret: envVars.GOOGLE_CLIENT_SECRET,
    },
    discord: {
      clientId: envVars.DISCORD_CLIENT_ID,
      clientSecret: envVars.DISCORD_CLIENT_SECRET,
    },
  },
  discord: {
    webhookUrl: envVars.DISCORD_WEBHOOK_URL,
    guildId: envVars.DISCORD_GUILD_ID,
  },
  relays: {
    botToken: envVars.DISCORD_BOT_TOKEN,
    weeklyChannelId: envVars.DISCORD_WEEKLY_CHANNEL_ID,
    huntsChannelId: envVars.DISCORD_HUNTS_CHANNEL_ID,
    huntSources: envVars.DISCORD_HUNT_SOURCES,
  },
  giphyApiKey: envVars.GIPHY_API_KEY,
  fflogs: {
    clientId: envVars.FFLOGS_CLIENT_ID,
    clientSecret: envVars.FFLOGS_CLIENT_SECRET,
  },
  githubToken: envVars.GITHUB_TOKEN,
  email: {
    resendApiKey: envVars.RESEND_API_KEY,
    from: envVars.EMAIL_FROM,
  },
  turnstile: {
    secretKey: envVars.TURNSTILE_SECRET_KEY,
    // Tokens are only taken from the site's own pages.
    hostnames: [new URL(envVars.BASE_URL).hostname],
  },
  uploadStorageBytes: envVars.UPLOAD_STORAGE_MB * 1024 * 1024,
  wakingSandsDailyNeurons: envVars.WAKING_SANDS_DAILY_NEURONS,
  features: envVars.FEATURES as readonly Feature[],
  checkApiResponses: envVars.CHECK_API_RESPONSES,
  stagingAccess: {
    apiToken: envVars.CF_ACCESS_API_TOKEN,
    accountId: envVars.CF_ACCOUNT_ID,
    policyId: envVars.CF_ACCESS_POLICY_ID || envVars.CF_ACCESS_GROUP_ID,
  },
};

export {config, FEATURES};
