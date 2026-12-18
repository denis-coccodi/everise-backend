import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import {AdminRouter, CloudflareStagingAccess, MemberDeletion} from './admin';
import {ArticlesService, CommentsService, articleRoutes} from './articles';
import {config} from './config';
import {Db} from './db';
import {HttpGet, dutiesRoutes} from './duties';
import {emailSenderFor} from './email';
import {eventRoutes} from './events';
import {docsRouter} from './api';
import {errorMiddleware} from './error-handler';
import {MemoryFileStore, UploadStorage} from './files';
import {LiveFeed, noLiveFeed} from './live/live-feed';
import {marketRouters, noMarket} from './market';
import {Auth} from './middleware';
import {PartyFinderBoard} from './party-finder';
import {githubFetch, plannerRoutes} from './planner';
import {partyFinderRoutes} from './party-finder-shares';
import {ProfilesRouter, ProfilesService} from './profiles';
import {relayRoutes} from './relays';
import {SitemapRouter, SitemapService} from './sitemap';
import {venueRoutes} from './venues';
import {RoulettePostsRouter, RoulettePostsService} from './roulette-posts';
import {SocialLoginRouter} from './social-login';
import {GifSearch, MediaRouter, MediaService} from './media';
import {DiscordAnnouncer, DiscordRouter, DiscordWidgetReader} from './discord';
import {NotificationsRouter, NotificationsService} from './notifications';
import {
  JWTService,
  LeakedPasswords,
  ProfileImagesService,
  UsersService,
  usersRoutes,
} from './users';
import {CharactersService, wakingSandsRoutes} from './waking-sands';
import {AppOptions} from './app-options-model';
import {lodestoneRouter} from './lodestone';

// httpGet is how the app reaches XIVAPI and now is its clock; tests pass fakes.
function createApp(
  db: Db,
  httpGet: HttpGet = url => fetch(url),
  now: () => Date = () => new Date(),
  liveFeed: LiveFeed = noLiveFeed,
  {
    fileStore = new MemoryFileStore(),
    loadBundledPicture = async () => undefined,
    stagingAccess = new CloudflareStagingAccess(config.stagingAccess),
    socialLogin = {settings: config.socialLogin},
    discord = config.discord,
    relays = config.relays,
    gifSearch = {apiKey: config.giphyApiKey},
    emailSender = emailSenderFor(config.email.resendApiKey, config.email.from),
    wakingSands = {},
    partyFinder = new PartyFinderBoard(url => fetch(url), now),
    market = noMarket,
    universalis = (url, init) => fetch(url, init),
    venues = url => fetch(url),
    events = url => fetch(url),
    lodestone = url =>
      fetch(url, {headers: {'User-Agent': 'Everise (+https://everise.dev)'}}),
    fflogs = {settings: config.fflogs, fetch: (url, init) => fetch(url, init)},
    cactbot = githubFetch(config.githubToken),
    turnstile = config.turnstile,
    leakedPasswords,
    uploadStorageBytes = config.uploadStorageBytes,
    features = config.features,
    jobs,
  }: AppOptions = {},
) {
  const leaked = leakedPasswords && new LeakedPasswords(leakedPasswords);
  const usersService = new UsersService(db, now, leaked);

  const jwtService = new JWTService(usersService, config.jwt.secretKey, {
    issuer: config.jwt.issuer,
    secondsToExpiration: config.jwt.secondsToExpiration,
  });

  const uploadStorage = new UploadStorage(db, uploadStorageBytes);

  const profileImagesService = new ProfileImagesService(
    db,
    fileStore,
    uploadStorage,
  );

  // The Waking Sands characters, as admins edited them; Tataru also posts
  // guests' roulette results, so posts' authors can be characters too.
  const charactersService = new CharactersService(
    db,
    profileImagesService,
    config.baseUrl,
  );

  const profilesService = new ProfilesService(
    db,
    usersService,
    charactersService,
  );

  const mediaService = new MediaService(db, fileStore, uploadStorage, now);

  // The Everise Discord channel: only what members choose to share.
  const discordAnnouncer = new DiscordAnnouncer(
    discord.webhookUrl,
    config.baseUrl,
    discord.fetch,
  );

  const articlesService = new ArticlesService(
    db,
    usersService,
    profilesService,
    liveFeed,
    mediaService,
    discordAnnouncer,
  );
  const commentsService = new CommentsService(
    db,
    articlesService,
    usersService,
    mediaService,
  );

  const auth = new Auth(jwtService);
  // What happened to members' posts, and who followed them: the header's bell.
  const notifications = new NotificationsService(db, profilesService, now);

  const usersRouters = usersRoutes({
    auth,
    db,
    usersService,
    jwtService,
    profileImagesService,
    emailSender,
    turnstile: {
      ...turnstile,
      hostnames: turnstile.hostnames ?? config.turnstile.hostnames,
    },
    baseUrl: config.baseUrl,
    now,
    leaked,
  });

  const socialLoginRouter = new SocialLoginRouter(
    usersService,
    jwtService,
    socialLogin.settings,
    config.baseUrl,
    socialLogin.fetch,
  ).router;

  const discordRouter = new DiscordRouter(
    auth,
    new DiscordWidgetReader(discord.guildId, now, discord.fetch),
    discordAnnouncer.available,
  ).router;

  const mediaRouter = new MediaRouter(
    auth,
    mediaService,
    new GifSearch(gifSearch.apiKey, gifSearch.fetch),
  ).router;

  const adminRouter = new AdminRouter(
    auth,
    usersService,
    stagingAccess,
    new MemberDeletion(db, usersService, profileImagesService, mediaService),
    charactersService,
    notifications,
  ).router;

  const profilesRouter = new ProfilesRouter(
    auth,
    usersService,
    profilesService,
    notifications,
  ).router;

  const articleRouters = articleRoutes({
    auth,
    db,
    articlesService,
    commentsService,
    usersService,
    profilesService,
    notifications,
    discord: discordAnnouncer,
    now,
  });

  // The cached game data (XIVAPI): duties, roulettes, jobs, images.
  const {
    router: dutiesRouter,
    dutiesService,
    xivApiClient,
  } = dutiesRoutes({
    db,
    httpGet,
    fileStore,
    refreshKey: config.dutiesRefreshKey,
    now,
  });

  const partyFinderParts = partyFinderRoutes({
    auth,
    db,
    source: partyFinder,
    dutiesByName: () => dutiesService.dutiesByName(),
    articlesService,
    profilesService,
    discord: discordAnnouncer,
    mediaService,
    notifications,
    now,
  });
  // The relayed Discord channels: the weekly posts and the hunt trains.
  const relayParts = relayRoutes({db, fileStore, settings: relays, now});
  // The community events (Partake) and the venues (FFXIV Venues), each
  // shown on the other's pages: an event's venue is looked up when asked.
  const eventParts = eventRoutes({
    auth,
    db,
    fetch: events,
    profilesService,
    discord: discordAnnouncer,
    venueAt: event => venueParts.venueAt(event),
    now,
  });
  const venueParts = venueRoutes({
    auth,
    db,
    fetch: venues,
    profilesService,
    discord: discordAnnouncer,
    events: eventParts.atVenues,
    now,
  });

  // What the Worker's cron trigger runs.
  if (jobs) {
    jobs.checkSharedListings = () => partyFinderParts.sharedListings.check();
    jobs.readRelays = () => relayParts.sync.sync();
  }

  // The Waking Sands chat, and the characters' remarks (on Workers AI).
  const sands = wakingSandsRoutes({
    auth,
    db,
    model: wakingSands.model,
    characters: charactersService,
    liveFeed,
    dailyNeurons: wakingSands.dailyNeurons ?? config.wakingSandsDailyNeurons,
    loadBundledPicture,
    now,
  });

  const roulettePostsRouter = new RoulettePostsRouter(
    auth,
    new RoulettePostsService(
      db,
      dutiesService,
      articlesService,
      sands.remarks,
      now,
    ),
    profilesService,
  ).router;

  const app = express();

  app.use(
    cors({
      origin: config.corsOrigins,
      credentials: true,
    }),
  );

  app.use(express.json());
  app.use(cookieParser());

  // Files under public/ (e.g. /assets/images/*) are served by Cloudflare's
  // static assets before a request ever reaches this app.

  app.use('/api', ...usersRouters);

  app.use('/api', socialLoginRouter);

  app.use('/api', discordRouter);
  app.use('/api', ...partyFinderParts.routers);
  app.use('/api', mediaRouter);

  app.use('/api', profilesRouter);
  const lodestoneParts = {auth, db, users: usersService, lodestone, now};
  app.use('/api', lodestoneRouter({...lodestoneParts, duties: dutiesService}));

  app.use('/api', ...articleRouters);
  app.use('/api', new NotificationsRouter(auth, notifications).router);

  app.use('/api', dutiesRouter);
  app.use('/api', relayParts.router);
  app.use('/api', ...venueParts.routers);
  app.use('/api', eventParts.router);
  const marketParts = {auth, db, httpGet, xivApiClient, market, universalis};
  const alertParts = {notifications, usersService, emailSender, jobs, now};
  const flags = {baseUrl: config.baseUrl, features};
  app.use('/api', ...marketRouters({...marketParts, ...alertParts, ...flags}));

  // The fight planner: the FFLogs reports it plans from.
  const planner = plannerRoutes({
    auth,
    db,
    files: fileStore,
    ...fflogs,
    duties: dutiesService,
    xivapi: httpGet,
    refreshKey: config.dutiesRefreshKey,
    cactbot,
    now,
  });
  app.use('/api', ...planner.routers);
  // Kept as cactbot has them, on the cron trigger.
  if (jobs) jobs.readScripts = planner.readScripts;

  app.use('/api', roulettePostsRouter);

  app.use('/api', sands.router);

  app.use('/api', adminRouter);

  const sitemap = new SitemapService(db, venueParts.listed, eventParts.listed);
  app.use('/api', new SitemapRouter(sitemap).router);

  // The API's description, built from the routes above.
  app.use('/api', docsRouter());

  app.use(errorMiddleware);

  return app;
}

export {AppOptions, createApp};
